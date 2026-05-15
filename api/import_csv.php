<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function import_asset_id(PDO $pdo, int $projectId, int $defaultAssetId, array $row): int
{
    $assetId = app_int($row, 'asset_id');
    if ($assetId !== null) {
        return $assetId;
    }

    $assetName = app_string($row, 'asset_name');
    if ($assetName === '') {
        return $defaultAssetId;
    }

    $stmt = $pdo->prepare("
        SELECT asset_id
        FROM assets
        WHERE kind = 'tree'
          AND is_active = 1
          AND name = :name
          AND (project_id IS NULL OR project_id = :project_id)
        ORDER BY project_id IS NOT NULL DESC, asset_id ASC
        LIMIT 1
    ");
    $stmt->execute([':name' => $assetName, ':project_id' => $projectId]);
    $found = $stmt->fetchColumn();
    return $found !== false ? (int)$found : $defaultAssetId;
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $context = app_default_context($pdo);

    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $layerId = app_int($params, 'layer_id', (int)$context['layer']['layer_id'], 1);
    $defaultAssetId = app_int($params, 'asset_id', (int)$context['asset']['asset_id'], 1);

    if (!isset($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
        app_fail('請上傳 CSV 檔案。', 400);
    }

    $file = $_FILES['file'];
    if ((int)$file['size'] <= 0) {
        app_fail('CSV 檔案是空的。', 400);
    }

    app_ensure_dir(app_config()['import_dir']);
    $safeName = date('Ymd_His') . '_' . preg_replace('/[^A-Za-z0-9_\.-]+/', '_', (string)$file['name']);
    $savedPath = app_config()['import_dir'] . DIRECTORY_SEPARATOR . $safeName;
    if (!move_uploaded_file($file['tmp_name'], $savedPath)) {
        app_fail('CSV 暫存失敗。', 500);
    }

    $handle = fopen($savedPath, 'r');
    if ($handle === false) {
        app_fail('無法讀取 CSV。', 500);
    }

    $headers = fgetcsv($handle);
    if ($headers === false) {
        app_fail('CSV 缺少標題列。', 400);
    }
    $headers = app_csv_headers($headers);

    $requiredAny = array_intersect($headers, ['lon', 'lat', 'x', 'y']);
    if (count($requiredAny) === 0) {
        app_fail('CSV 至少需要 lon/lat 或 x/y 欄位。', 400);
    }

    $insert = $pdo->prepare("
        INSERT INTO tree_instances
            (project_id, version_id, layer_id, asset_id, name, lon, lat, height_m, scale, rotation_deg,
             trunk_diameter_m, crown_radius_m, source, properties_json, created_at, updated_at, geom)
        VALUES
            (:project_id, :version_id, :layer_id, :asset_id, :name, :lon, :lat, :height_m, :scale, :rotation_deg,
             :trunk_diameter_m, :crown_radius_m, 'csv', :properties_json, :created_at, :updated_at, GeomFromText(:wkt, 4326))
    ");

    $pdo->beginTransaction();
    $imported = 0;
    $errors = [];
    $lineNo = 1;
    $now = app_now();
    while (($values = fgetcsv($handle)) !== false) {
        $lineNo++;
        $row = [];
        foreach ($headers as $idx => $header) {
            $row[$header] = $values[$idx] ?? '';
        }

        $coord = app_coord_from_input($pdo, $row);
        if ($coord === null) {
            $errors[] = ['line' => $lineNo, 'error' => '座標不合法或 EPSG 不支援'];
            continue;
        }

        $assetId = import_asset_id($pdo, $projectId, $defaultAssetId, $row);
        $name = app_string($row, 'name', 'CSV 樹點 ' . $lineNo);
        $properties = [
            'csv_line' => $lineNo,
            'source_epsg' => $coord['epsg'],
        ];

        $insert->execute([
            ':project_id' => $projectId,
            ':version_id' => $versionId,
            ':layer_id' => $layerId,
            ':asset_id' => $assetId,
            ':name' => $name,
            ':lon' => $coord['lon'],
            ':lat' => $coord['lat'],
            ':height_m' => app_float($row, 'height_m', 0.0) ?? 0.0,
            ':scale' => app_float($row, 'scale', 1.0) ?? 1.0,
            ':rotation_deg' => app_float($row, 'rotation_deg', 0.0) ?? 0.0,
            ':trunk_diameter_m' => app_float($row, 'trunk_diameter_m', 0.0) ?? 0.0,
            ':crown_radius_m' => app_float($row, 'crown_radius_m', 0.0) ?? 0.0,
            ':properties_json' => app_json_text($properties),
            ':created_at' => $now,
            ':updated_at' => $now,
            ':wkt' => 'POINT(' . $coord['lon'] . ' ' . $coord['lat'] . ')',
        ]);
        $imported++;
    }
    fclose($handle);
    $pdo->commit();

    app_json([
        'ok' => true,
        'imported' => $imported,
        'error_count' => count($errors),
        'errors' => array_slice($errors, 0, 100),
        'saved_file' => basename($savedPath),
    ]);
} catch (Throwable $e) {
    if (isset($handle) && is_resource($handle)) {
        fclose($handle);
    }
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

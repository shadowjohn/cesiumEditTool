<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

try {
    $pdo = app_pdo();
    $context = app_default_context($pdo);
    $spatialite = $pdo->query('SELECT spatialite_version()')->fetchColumn();

    $projectId = (int)$context['project']['project_id'];
    $versionId = (int)$context['version']['version_id'];
    $layerId = (int)$context['layer']['layer_id'];
    $assetId = (int)$context['asset']['asset_id'];
    $now = app_now();
    $lon = 121.41765;
    $lat = 25.17395;

    $pdo->beginTransaction();
    $stmt = $pdo->prepare("
        INSERT INTO tree_instances
            (project_id, version_id, layer_id, asset_id, name, lon, lat, height_m, scale, rotation_deg, source, properties_json, created_at, updated_at, geom)
        VALUES
            (:project_id, :version_id, :layer_id, :asset_id, 'smoke-test-tree', :lon, :lat, 0, 1, 0, 'smoke_test', '{}', :created_at, :updated_at, GeomFromText(:wkt, 4326))
    ");
    $stmt->execute([
        ':project_id' => $projectId,
        ':version_id' => $versionId,
        ':layer_id' => $layerId,
        ':asset_id' => $assetId,
        ':lon' => $lon,
        ':lat' => $lat,
        ':created_at' => $now,
        ':updated_at' => $now,
        ':wkt' => 'POINT(' . $lon . ' ' . $lat . ')',
    ]);
    $treeId = (int)$pdo->lastInsertId();

    $tree = app_tree_by_id($pdo, $treeId);
    if (!$tree) {
        throw new RuntimeException('新增樹點後查不到資料。');
    }

    $stmt = $pdo->prepare("
        SELECT COUNT(*) AS count
        FROM tree_instances
        WHERE project_id = :project_id
          AND version_id = :version_id
          AND lon BETWEEN 121.41 AND 121.43
          AND lat BETWEEN 25.16 AND 25.19
    ");
    $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
    $bboxCount = (int)$stmt->fetchColumn();
    if ($bboxCount < 1) {
        throw new RuntimeException('bbox 查詢沒有命中測試樹點。');
    }

    $coord = app_coord_from_input($pdo, ['x' => '296000', 'y' => '2789000', 'epsg' => '3826']);
    if ($coord === null) {
        throw new RuntimeException('EPSG:3826 轉換失敗。');
    }
    if ($coord['lon'] < 120 || $coord['lon'] > 123 || $coord['lat'] < 21 || $coord['lat'] > 26) {
        throw new RuntimeException('EPSG:3826 轉換結果超出台灣合理範圍。');
    }

    $stmt = $pdo->prepare('DELETE FROM tree_instances WHERE tree_id = :tree_id');
    $stmt->execute([':tree_id' => $treeId]);
    $pdo->commit();

    echo json_encode([
        'ok' => true,
        'spatialite_version' => $spatialite,
        'project_id' => $projectId,
        'version_id' => $versionId,
        'bbox_count' => $bboxCount,
        'epsg3826_sample' => $coord,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}

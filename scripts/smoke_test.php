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

    $stmt = $pdo->prepare("
        INSERT INTO scene_items
            (project_id, version_id, layer_id, asset_id, item_type, geometry_type, name, lon, lat,
             height_m, width_m, length_m, rotation_deg, color, opacity, source, properties_json,
             created_at, updated_at, geom)
        SELECT
            :project_id, :version_id, l.layer_id, a.asset_id, 'building', 'POINT', 'smoke-test-building',
            121.4174, 25.1737, 12, 20, 24, 0, '#d9d0bd', 0.8, 'smoke_test', '{}',
            :created_at, :updated_at, GeomFromText('POINT(121.4174 25.1737)', 4326)
        FROM layers l
        JOIN assets a ON a.project_id = l.project_id AND a.kind = 'building'
        WHERE l.project_id = :project_id_lookup
          AND l.layer_type = 'building'
        LIMIT 1
    ");
    $stmt->execute([
        ':project_id' => $projectId,
        ':version_id' => $versionId,
        ':created_at' => $now,
        ':updated_at' => $now,
        ':project_id_lookup' => $projectId,
    ]);
    $itemId = (int)$pdo->lastInsertId();
    if ($itemId <= 0 || app_scene_item_by_id($pdo, $itemId) === null) {
        throw new RuntimeException('場景元件新增/查詢失敗。');
    }

    $stmt = $pdo->prepare('DELETE FROM scene_items WHERE item_id = :item_id');
    $stmt->execute([':item_id' => $itemId]);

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
        'scene_item_smoke' => true,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}

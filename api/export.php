<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $context = app_default_context($pdo);
    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $format = strtolower(app_string($params, 'format', 'geojson'));

    $treeStmt = $pdo->prepare(app_tree_select_sql() . "
        WHERE t.project_id = :project_id AND t.version_id = :version_id
        ORDER BY t.tree_id ASC
    ");
    $treeStmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
    $trees = $treeStmt->fetchAll();

    if ($format === 'csv') {
        app_download_headers('cesium_trees_v' . $versionId . '.csv', 'text/csv; charset=utf-8');
        $out = fopen('php://output', 'w');
        fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, ['tree_id', 'name', 'lon', 'lat', 'height_m', 'scale', 'rotation_deg', 'asset_name', 'layer_name', 'source']);
        foreach ($trees as $tree) {
            fputcsv($out, [
                $tree['tree_id'],
                $tree['name'],
                $tree['lon'],
                $tree['lat'],
                $tree['height_m'],
                $tree['scale'],
                $tree['rotation_deg'],
                $tree['asset_name'],
                $tree['layer_name'],
                $tree['source'],
            ]);
        }
        fclose($out);
        exit;
    }

    if ($format === 'manifest') {
        $stmt = $pdo->prepare('SELECT * FROM projects WHERE project_id = :project_id');
        $stmt->execute([':project_id' => $projectId]);
        $project = $stmt->fetch();

        $stmt = $pdo->prepare('SELECT * FROM project_versions WHERE version_id = :version_id');
        $stmt->execute([':version_id' => $versionId]);
        $version = $stmt->fetch();

        $stmt = $pdo->prepare('SELECT * FROM layers WHERE project_id = :project_id ORDER BY sort_order ASC');
        $stmt->execute([':project_id' => $projectId]);
        $layers = $stmt->fetchAll();

        $stmt = $pdo->prepare('SELECT * FROM assets WHERE project_id IS NULL OR project_id = :project_id ORDER BY asset_id ASC');
        $stmt->execute([':project_id' => $projectId]);
        $assets = $stmt->fetchAll();

        $stmt = $pdo->prepare("
            SELECT s.*, AsGeoJSON(s.geom) AS geometry_json
            FROM scatter_areas s
            WHERE s.project_id = :project_id AND s.version_id = :version_id
            ORDER BY s.scatter_area_id ASC
        ");
        $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
        $scatterAreas = $stmt->fetchAll();

        $stmt = $pdo->prepare(app_scene_item_select_sql() . "
            WHERE s.project_id = :project_id AND s.version_id = :version_id
            ORDER BY s.item_id ASC
        ");
        $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
        $sceneItems = $stmt->fetchAll();

        app_download_headers('cesium_scene_manifest_v' . $versionId . '.json', 'application/json; charset=utf-8');
        echo json_encode([
            'project' => $project,
            'version' => $version,
            'layers' => $layers,
            'assets' => $assets,
            'scatter_areas' => $scatterAreas,
            'scene_items' => $sceneItems,
            'tree_count' => count($trees),
            'scene_item_count' => count($sceneItems),
            'exported_at' => date(DATE_ATOM),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        exit;
    }

    $features = [];
    foreach ($trees as $tree) {
        $features[] = [
            'type' => 'Feature',
            'geometry' => [
                'type' => 'Point',
                'coordinates' => [(float)$tree['lon'], (float)$tree['lat'], (float)$tree['height_m']],
            ],
            'properties' => [
                'feature_type' => 'tree',
                'tree_id' => (int)$tree['tree_id'],
                'name' => $tree['name'],
                'asset_id' => (int)$tree['asset_id'],
                'asset_name' => $tree['asset_name'],
                'layer_id' => (int)$tree['layer_id'],
                'layer_name' => $tree['layer_name'],
                'scale' => (float)$tree['scale'],
                'rotation_deg' => (float)$tree['rotation_deg'],
                'source' => $tree['source'],
            ],
        ];
    }

    $stmt = $pdo->prepare("
        SELECT s.*, AsGeoJSON(s.geom) AS geometry_json, a.name AS asset_name, l.name AS layer_name
        FROM scatter_areas s
        JOIN assets a ON a.asset_id = s.asset_id
        JOIN layers l ON l.layer_id = s.layer_id
        WHERE s.project_id = :project_id AND s.version_id = :version_id
        ORDER BY s.scatter_area_id ASC
    ");
    $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
    foreach ($stmt->fetchAll() as $area) {
        $features[] = [
            'type' => 'Feature',
            'geometry' => json_decode((string)$area['geometry_json'], true),
            'properties' => [
                'feature_type' => 'scatter_area',
                'scatter_area_id' => (int)$area['scatter_area_id'],
                'name' => $area['name'],
                'asset_name' => $area['asset_name'],
                'layer_name' => $area['layer_name'],
                'density_per_ha' => (float)$area['density_per_ha'],
                'seed' => (int)$area['seed'],
                'area_m2' => (float)$area['area_m2'],
                'generated_count' => (int)$area['generated_count'],
            ],
        ];
    }

    $stmt = $pdo->prepare(app_scene_item_select_sql() . "
        WHERE s.project_id = :project_id AND s.version_id = :version_id
        ORDER BY s.item_id ASC
    ");
    $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
    foreach ($stmt->fetchAll() as $item) {
        $features[] = [
            'type' => 'Feature',
            'geometry' => json_decode((string)$item['geometry_json'], true),
            'properties' => [
                'feature_type' => 'scene_item',
                'item_id' => (int)$item['item_id'],
                'item_type' => $item['item_type'],
                'geometry_type' => $item['geometry_type'],
                'name' => $item['name'],
                'asset_id' => (int)$item['asset_id'],
                'asset_name' => $item['asset_name'],
                'layer_id' => (int)$item['layer_id'],
                'layer_name' => $item['layer_name'],
                'height_m' => (float)$item['height_m'],
                'width_m' => (float)$item['width_m'],
                'length_m' => (float)$item['length_m'],
                'rotation_deg' => (float)$item['rotation_deg'],
                'color' => $item['color'],
                'opacity' => (float)$item['opacity'],
            ],
        ];
    }

    app_download_headers('cesium_scene_v' . $versionId . '.geojson', 'application/geo+json; charset=utf-8');
    echo json_encode([
        'type' => 'FeatureCollection',
        'features' => $features,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
} catch (Throwable $e) {
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

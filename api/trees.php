<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function trees_query(PDO $pdo, array $params): array
{
    $context = app_default_context($pdo);
    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $limit = app_int($params, 'limit', 5000, 1, 50000);

    $where = ['t.project_id = :project_id', 't.version_id = :version_id'];
    $bind = [':project_id' => $projectId, ':version_id' => $versionId];

    $minLon = app_float($params, 'minLon');
    $minLat = app_float($params, 'minLat');
    $maxLon = app_float($params, 'maxLon');
    $maxLat = app_float($params, 'maxLat');
    if ($minLon !== null && $minLat !== null && $maxLon !== null && $maxLat !== null) {
        $where[] = 't.lon BETWEEN :min_lon AND :max_lon';
        $where[] = 't.lat BETWEEN :min_lat AND :max_lat';
        $bind[':min_lon'] = min($minLon, $maxLon);
        $bind[':max_lon'] = max($minLon, $maxLon);
        $bind[':min_lat'] = min($minLat, $maxLat);
        $bind[':max_lat'] = max($minLat, $maxLat);
    }

    $sql = app_tree_select_sql() . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY t.tree_id ASC LIMIT :limit';
    $stmt = $pdo->prepare($sql);
    foreach ($bind as $key => $value) {
        $stmt->bindValue($key, $value);
    }
    $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
    $stmt->execute();
    return $stmt->fetchAll();
}

function trees_insert(PDO $pdo, array $params, string $source = 'manual', ?int $scatterAreaId = null): int
{
    $context = app_default_context($pdo);
    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $layerId = app_int($params, 'layer_id', (int)$context['layer']['layer_id'], 1);
    $assetId = app_int($params, 'asset_id', (int)$context['asset']['asset_id'], 1);
    $lon = app_float($params, 'lon');
    $lat = app_float($params, 'lat');
    if ($lon === null || $lat === null || !app_valid_lon_lat($lon, $lat)) {
        app_fail('樹點座標不合法。', 400);
    }
    $now = app_now();
    $stmt = $pdo->prepare("
        INSERT INTO tree_instances
            (project_id, version_id, layer_id, asset_id, scatter_area_id, name, lon, lat, height_m, scale, rotation_deg,
             trunk_diameter_m, crown_radius_m, source, properties_json, created_at, updated_at, geom)
        VALUES
            (:project_id, :version_id, :layer_id, :asset_id, :scatter_area_id, :name, :lon, :lat, :height_m, :scale, :rotation_deg,
             :trunk_diameter_m, :crown_radius_m, :source, :properties_json, :created_at, :updated_at, GeomFromText(:wkt, 4326))
    ");
    $stmt->execute([
        ':project_id' => $projectId,
        ':version_id' => $versionId,
        ':layer_id' => $layerId,
        ':asset_id' => $assetId,
        ':scatter_area_id' => $scatterAreaId,
        ':name' => app_string($params, 'name'),
        ':lon' => $lon,
        ':lat' => $lat,
        ':height_m' => app_float($params, 'height_m', 0.0) ?? 0.0,
        ':scale' => app_float($params, 'scale', 1.0) ?? 1.0,
        ':rotation_deg' => app_float($params, 'rotation_deg', 0.0) ?? 0.0,
        ':trunk_diameter_m' => app_float($params, 'trunk_diameter_m', 0.0) ?? 0.0,
        ':crown_radius_m' => app_float($params, 'crown_radius_m', 0.0) ?? 0.0,
        ':source' => $source,
        ':properties_json' => app_json_text(app_json_param($params, 'properties', [])),
        ':created_at' => $now,
        ':updated_at' => $now,
        ':wkt' => 'POINT(' . $lon . ' ' . $lat . ')',
    ]);
    return (int)$pdo->lastInsertId();
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $action = app_action($params);

    if ($action === 'list' || $action === 'bbox') {
        app_json(['ok' => true, 'items' => trees_query($pdo, $params)]);
    }

    if ($action === 'get') {
        $treeId = app_require_id($params, 'tree_id');
        $tree = app_tree_by_id($pdo, $treeId);
        if (!$tree) {
            app_fail('找不到樹點。', 404);
        }
        app_json(['ok' => true, 'item' => $tree]);
    }

    if ($action === 'create') {
        $treeId = trees_insert($pdo, $params, app_string($params, 'source', 'manual'));
        app_json(['ok' => true, 'tree_id' => $treeId, 'item' => app_tree_by_id($pdo, $treeId)]);
    }

    if ($action === 'update') {
        $treeId = app_require_id($params, 'tree_id');
        $lon = app_float($params, 'lon');
        $lat = app_float($params, 'lat');
        if ($lon === null || $lat === null || !app_valid_lon_lat($lon, $lat)) {
            app_fail('樹點座標不合法。', 400);
        }
        $stmt = $pdo->prepare("
            UPDATE tree_instances
            SET layer_id = :layer_id,
                asset_id = :asset_id,
                name = :name,
                lon = :lon,
                lat = :lat,
                height_m = :height_m,
                scale = :scale,
                rotation_deg = :rotation_deg,
                trunk_diameter_m = :trunk_diameter_m,
                crown_radius_m = :crown_radius_m,
                properties_json = :properties_json,
                updated_at = :updated_at,
                geom = GeomFromText(:wkt, 4326)
            WHERE tree_id = :tree_id
        ");
        $stmt->execute([
            ':tree_id' => $treeId,
            ':layer_id' => app_require_id($params, 'layer_id'),
            ':asset_id' => app_require_id($params, 'asset_id'),
            ':name' => app_string($params, 'name'),
            ':lon' => $lon,
            ':lat' => $lat,
            ':height_m' => app_float($params, 'height_m', 0.0) ?? 0.0,
            ':scale' => app_float($params, 'scale', 1.0) ?? 1.0,
            ':rotation_deg' => app_float($params, 'rotation_deg', 0.0) ?? 0.0,
            ':trunk_diameter_m' => app_float($params, 'trunk_diameter_m', 0.0) ?? 0.0,
            ':crown_radius_m' => app_float($params, 'crown_radius_m', 0.0) ?? 0.0,
            ':properties_json' => app_json_text(app_json_param($params, 'properties', [])),
            ':updated_at' => app_now(),
            ':wkt' => 'POINT(' . $lon . ' ' . $lat . ')',
        ]);
        app_json(['ok' => true, 'item' => app_tree_by_id($pdo, $treeId)]);
    }

    if ($action === 'delete') {
        $treeId = app_require_id($params, 'tree_id');
        $stmt = $pdo->prepare('DELETE FROM tree_instances WHERE tree_id = :tree_id');
        $stmt->execute([':tree_id' => $treeId]);
        app_json(['ok' => true, 'tree_id' => $treeId]);
    }

    app_fail('不支援的 action：' . $action, 400);
} catch (Throwable $e) {
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

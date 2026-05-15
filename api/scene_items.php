<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function scene_items_query(PDO $pdo, array $params): array
{
    $context = app_default_context($pdo);
    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $itemType = app_string($params, 'item_type');

    $where = ['s.project_id = :project_id', 's.version_id = :version_id'];
    $bind = [':project_id' => $projectId, ':version_id' => $versionId];
    if ($itemType !== '') {
        $where[] = 's.item_type = :item_type';
        $bind[':item_type'] = $itemType;
    }

    $stmt = $pdo->prepare(app_scene_item_select_sql() . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY s.item_id ASC');
    $stmt->execute($bind);
    return $stmt->fetchAll();
}

function scene_item_payload(PDO $pdo, array $params): array
{
    $context = app_default_context($pdo);
    $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
    $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
    $itemType = app_string($params, 'item_type', 'object');
    $layerId = app_int($params, 'layer_id');
    if ($layerId === null) {
        $stmt = $pdo->prepare("
            SELECT layer_id
            FROM layers
            WHERE project_id = :project_id AND layer_type = :layer_type
            ORDER BY sort_order ASC
            LIMIT 1
        ");
        $stmt->execute([':project_id' => $projectId, ':layer_type' => $itemType]);
        $layerId = (int)($stmt->fetchColumn() ?: $context['layer']['layer_id']);
    }

    $assetId = app_int($params, 'asset_id');
    if ($assetId === null) {
        $stmt = $pdo->prepare("
            SELECT asset_id
            FROM assets
            WHERE kind = :kind
              AND is_active = 1
              AND (project_id IS NULL OR project_id = :project_id)
            ORDER BY project_id IS NOT NULL DESC, asset_id ASC
            LIMIT 1
        ");
        $stmt->execute([':kind' => $itemType, ':project_id' => $projectId]);
        $assetId = (int)($stmt->fetchColumn() ?: $context['asset']['asset_id']);
    }

    $geom = app_geometry_from_params($params);
    return [
        'project_id' => $projectId,
        'version_id' => $versionId,
        'layer_id' => $layerId,
        'asset_id' => $assetId,
        'item_type' => $itemType,
        'geometry_type' => $geom['geometry_type'],
        'wkt' => $geom['wkt'],
        'lon' => $geom['lon'],
        'lat' => $geom['lat'],
        'name' => app_string($params, 'name', '場景元件'),
        'height_m' => app_float($params, 'height_m', 0.0) ?? 0.0,
        'width_m' => app_float($params, 'width_m', 10.0) ?? 10.0,
        'length_m' => app_float($params, 'length_m', 10.0) ?? 10.0,
        'depth_m' => app_float($params, 'depth_m', 0.0) ?? 0.0,
        'scale' => app_float($params, 'scale', 1.0) ?? 1.0,
        'rotation_deg' => app_float($params, 'rotation_deg', 0.0) ?? 0.0,
        'color' => app_string($params, 'color', '#e3b44b'),
        'opacity' => app_float($params, 'opacity', 0.75) ?? 0.75,
        'properties_json' => app_json_text(app_json_param($params, 'properties', [])),
    ];
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $action = app_action($params);

    if ($action === 'list') {
        app_json(['ok' => true, 'items' => scene_items_query($pdo, $params)]);
    }

    if ($action === 'get') {
        $itemId = app_require_id($params, 'item_id');
        $item = app_scene_item_by_id($pdo, $itemId);
        if (!$item) {
            app_fail('找不到場景元件。', 404);
        }
        app_json(['ok' => true, 'item' => $item]);
    }

    if ($action === 'create') {
        $payload = scene_item_payload($pdo, $params);
        $now = app_now();
        $stmt = $pdo->prepare("
            INSERT INTO scene_items
                (project_id, version_id, layer_id, asset_id, item_type, geometry_type, name, lon, lat,
                 height_m, width_m, length_m, depth_m, scale, rotation_deg, color, opacity, source,
                 properties_json, created_at, updated_at, geom)
            VALUES
                (:project_id, :version_id, :layer_id, :asset_id, :item_type, :geometry_type, :name, :lon, :lat,
                 :height_m, :width_m, :length_m, :depth_m, :scale, :rotation_deg, :color, :opacity, 'manual',
                 :properties_json, :created_at, :updated_at, GeomFromText(:wkt, 4326))
        ");
        $stmt->execute([
            ':project_id' => $payload['project_id'],
            ':version_id' => $payload['version_id'],
            ':layer_id' => $payload['layer_id'],
            ':asset_id' => $payload['asset_id'],
            ':item_type' => $payload['item_type'],
            ':geometry_type' => $payload['geometry_type'],
            ':name' => $payload['name'],
            ':lon' => $payload['lon'],
            ':lat' => $payload['lat'],
            ':height_m' => $payload['height_m'],
            ':width_m' => $payload['width_m'],
            ':length_m' => $payload['length_m'],
            ':depth_m' => $payload['depth_m'],
            ':scale' => $payload['scale'],
            ':rotation_deg' => $payload['rotation_deg'],
            ':color' => $payload['color'],
            ':opacity' => $payload['opacity'],
            ':properties_json' => $payload['properties_json'],
            ':created_at' => $now,
            ':updated_at' => $now,
            ':wkt' => $payload['wkt'],
        ]);
        $itemId = (int)$pdo->lastInsertId();
        app_json(['ok' => true, 'item_id' => $itemId, 'item' => app_scene_item_by_id($pdo, $itemId)]);
    }

    if ($action === 'update') {
        $itemId = app_require_id($params, 'item_id');
        $payload = scene_item_payload($pdo, $params);
        $stmt = $pdo->prepare("
            UPDATE scene_items
            SET layer_id = :layer_id,
                asset_id = :asset_id,
                item_type = :item_type,
                geometry_type = :geometry_type,
                name = :name,
                lon = :lon,
                lat = :lat,
                height_m = :height_m,
                width_m = :width_m,
                length_m = :length_m,
                depth_m = :depth_m,
                scale = :scale,
                rotation_deg = :rotation_deg,
                color = :color,
                opacity = :opacity,
                properties_json = :properties_json,
                updated_at = :updated_at,
                geom = GeomFromText(:wkt, 4326)
            WHERE item_id = :item_id
        ");
        $stmt->execute([
            ':item_id' => $itemId,
            ':layer_id' => $payload['layer_id'],
            ':asset_id' => $payload['asset_id'],
            ':item_type' => $payload['item_type'],
            ':geometry_type' => $payload['geometry_type'],
            ':name' => $payload['name'],
            ':lon' => $payload['lon'],
            ':lat' => $payload['lat'],
            ':height_m' => $payload['height_m'],
            ':width_m' => $payload['width_m'],
            ':length_m' => $payload['length_m'],
            ':depth_m' => $payload['depth_m'],
            ':scale' => $payload['scale'],
            ':rotation_deg' => $payload['rotation_deg'],
            ':color' => $payload['color'],
            ':opacity' => $payload['opacity'],
            ':properties_json' => $payload['properties_json'],
            ':updated_at' => app_now(),
            ':wkt' => $payload['wkt'],
        ]);
        app_json(['ok' => true, 'item' => app_scene_item_by_id($pdo, $itemId)]);
    }

    if ($action === 'delete') {
        $itemId = app_require_id($params, 'item_id');
        $stmt = $pdo->prepare('DELETE FROM scene_items WHERE item_id = :item_id');
        $stmt->execute([':item_id' => $itemId]);
        app_json(['ok' => true, 'item_id' => $itemId]);
    }

    app_fail('不支援的 action：' . $action, 400);
} catch (Throwable $e) {
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

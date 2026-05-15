<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function scatter_seed_state(int $seed): int
{
    return $seed > 0 ? $seed : 1;
}

function scatter_rand01(int &$state): float
{
    $state = (int)(($state * 1664525 + 1013904223) % 4294967296);
    return $state / 4294967296;
}

function scatter_point_in_polygon(float $lon, float $lat, array $polygon): bool
{
    $inside = false;
    $count = count($polygon);
    for ($i = 0, $j = $count - 1; $i < $count; $j = $i++) {
        $xi = (float)$polygon[$i][0];
        $yi = (float)$polygon[$i][1];
        $xj = (float)$polygon[$j][0];
        $yj = (float)$polygon[$j][1];
        $intersect = (($yi > $lat) !== ($yj > $lat))
            && ($lon < ($xj - $xi) * ($lat - $yi) / (($yj - $yi) ?: 1.0E-12) + $xi);
        if ($intersect) {
            $inside = !$inside;
        }
    }
    return $inside;
}

function scatter_generate(PDO $pdo, array $params): array
{
    $polygon = app_json_param($params, 'polygon');
    $wkt = app_wkt_polygon($polygon);
    $areaM2 = app_area_m2($pdo, $wkt);
    $density = max(0.0, app_float($params, 'density_per_ha', 30.0) ?? 30.0);
    $maxCount = app_int($params, 'max_count', 2000, 1, 10000) ?? 2000;
    $targetCount = min($maxCount, max(0, (int)round(($areaM2 / 10000.0) * $density)));

    $minLon = min(array_map(static fn($p) => (float)$p[0], $polygon));
    $maxLon = max(array_map(static fn($p) => (float)$p[0], $polygon));
    $minLat = min(array_map(static fn($p) => (float)$p[1], $polygon));
    $maxLat = max(array_map(static fn($p) => (float)$p[1], $polygon));

    $state = scatter_seed_state(app_int($params, 'seed', 1) ?? 1);
    $minScale = app_float($params, 'min_scale', 0.85) ?? 0.85;
    $maxScale = app_float($params, 'max_scale', 1.25) ?? 1.25;
    $minHeight = app_float($params, 'min_height_m', 0.0) ?? 0.0;
    $maxHeight = app_float($params, 'max_height_m', 0.0) ?? 0.0;
    if ($minScale > $maxScale) {
        [$minScale, $maxScale] = [$maxScale, $minScale];
    }
    if ($minHeight > $maxHeight) {
        [$minHeight, $maxHeight] = [$maxHeight, $minHeight];
    }

    $points = [];
    $attempts = 0;
    $maxAttempts = max(100, $targetCount * 80);
    while (count($points) < $targetCount && $attempts < $maxAttempts) {
        $attempts++;
        $lon = $minLon + ($maxLon - $minLon) * scatter_rand01($state);
        $lat = $minLat + ($maxLat - $minLat) * scatter_rand01($state);
        if (!scatter_point_in_polygon($lon, $lat, $polygon)) {
            continue;
        }
        $scale = $minScale + ($maxScale - $minScale) * scatter_rand01($state);
        $height = $minHeight + ($maxHeight - $minHeight) * scatter_rand01($state);
        $rotation = scatter_rand01($state) * 360.0;
        $points[] = [
            'lon' => $lon,
            'lat' => $lat,
            'scale' => round($scale, 4),
            'height_m' => round($height, 3),
            'rotation_deg' => round($rotation, 2),
        ];
    }

    return [
        'wkt' => $wkt,
        'area_m2' => $areaM2,
        'target_count' => $targetCount,
        'generated_count' => count($points),
        'points' => $points,
    ];
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $action = app_action($params, 'preview');
    $context = app_default_context($pdo);

    if ($action === 'list') {
        $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
        $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
        $stmt = $pdo->prepare("
            SELECT s.*, AsGeoJSON(s.geom) AS geometry_json, a.name AS asset_name, l.name AS layer_name
            FROM scatter_areas s
            JOIN assets a ON a.asset_id = s.asset_id
            JOIN layers l ON l.layer_id = s.layer_id
            WHERE s.project_id = :project_id AND s.version_id = :version_id
            ORDER BY s.scatter_area_id DESC
        ");
        $stmt->execute([':project_id' => $projectId, ':version_id' => $versionId]);
        app_json(['ok' => true, 'items' => $stmt->fetchAll()]);
    }

    if ($action === 'preview') {
        $result = scatter_generate($pdo, $params);
        unset($result['wkt']);
        app_json(['ok' => true] + $result);
    }

    if ($action === 'commit') {
        $projectId = app_int($params, 'project_id', (int)$context['project']['project_id'], 1);
        $versionId = app_int($params, 'version_id', (int)$context['version']['version_id'], 1);
        $layerId = app_int($params, 'layer_id', (int)$context['layer']['layer_id'], 1);
        $assetId = app_int($params, 'asset_id', (int)$context['asset']['asset_id'], 1);
        $name = app_string($params, 'name', '散佈區 ' . date('His'));
        $seed = app_int($params, 'seed', 1) ?? 1;
        $density = app_float($params, 'density_per_ha', 30.0) ?? 30.0;
        $minScale = app_float($params, 'min_scale', 0.85) ?? 0.85;
        $maxScale = app_float($params, 'max_scale', 1.25) ?? 1.25;
        $minHeight = app_float($params, 'min_height_m', 0.0) ?? 0.0;
        $maxHeight = app_float($params, 'max_height_m', 0.0) ?? 0.0;
        $result = scatter_generate($pdo, $params);
        $now = app_now();

        $pdo->beginTransaction();
        $stmt = $pdo->prepare("
            INSERT INTO scatter_areas
                (project_id, version_id, layer_id, asset_id, name, density_per_ha, seed, min_scale, max_scale,
                 min_height_m, max_height_m, area_m2, generated_count, rules_json, created_at, updated_at, geom)
            VALUES
                (:project_id, :version_id, :layer_id, :asset_id, :name, :density_per_ha, :seed, :min_scale, :max_scale,
                 :min_height_m, :max_height_m, :area_m2, :generated_count, :rules_json, :created_at, :updated_at, GeomFromText(:wkt, 4326))
        ");
        $stmt->execute([
            ':project_id' => $projectId,
            ':version_id' => $versionId,
            ':layer_id' => $layerId,
            ':asset_id' => $assetId,
            ':name' => $name,
            ':density_per_ha' => $density,
            ':seed' => $seed,
            ':min_scale' => $minScale,
            ':max_scale' => $maxScale,
            ':min_height_m' => $minHeight,
            ':max_height_m' => $maxHeight,
            ':area_m2' => $result['area_m2'],
            ':generated_count' => $result['generated_count'],
            ':rules_json' => app_json_text([
                'polygon' => app_json_param($params, 'polygon'),
                'max_count' => app_int($params, 'max_count', 2000, 1, 10000),
            ]),
            ':created_at' => $now,
            ':updated_at' => $now,
            ':wkt' => $result['wkt'],
        ]);
        $scatterAreaId = (int)$pdo->lastInsertId();

        $insertTree = $pdo->prepare("
            INSERT INTO tree_instances
                (project_id, version_id, layer_id, asset_id, scatter_area_id, name, lon, lat, height_m, scale, rotation_deg,
                 source, properties_json, created_at, updated_at, geom)
            VALUES
                (:project_id, :version_id, :layer_id, :asset_id, :scatter_area_id, :name, :lon, :lat, :height_m, :scale, :rotation_deg,
                 'scatter', :properties_json, :created_at, :updated_at, GeomFromText(:wkt, 4326))
        ");
        $idx = 0;
        foreach ($result['points'] as $point) {
            $idx++;
            $insertTree->execute([
                ':project_id' => $projectId,
                ':version_id' => $versionId,
                ':layer_id' => $layerId,
                ':asset_id' => $assetId,
                ':scatter_area_id' => $scatterAreaId,
                ':name' => $name . ' #' . $idx,
                ':lon' => $point['lon'],
                ':lat' => $point['lat'],
                ':height_m' => $point['height_m'],
                ':scale' => $point['scale'],
                ':rotation_deg' => $point['rotation_deg'],
                ':properties_json' => app_json_text(['scatter_area_id' => $scatterAreaId]),
                ':created_at' => $now,
                ':updated_at' => $now,
                ':wkt' => 'POINT(' . $point['lon'] . ' ' . $point['lat'] . ')',
            ]);
        }
        $pdo->commit();

        app_json([
            'ok' => true,
            'scatter_area_id' => $scatterAreaId,
            'generated_count' => $result['generated_count'],
            'area_m2' => $result['area_m2'],
        ]);
    }

    app_fail('不支援的 action：' . $action, 400);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

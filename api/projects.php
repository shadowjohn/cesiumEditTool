<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function projects_bundle(PDO $pdo): array
{
    $projects = $pdo->query('SELECT * FROM projects ORDER BY is_default DESC, project_id ASC')->fetchAll();

    $versions = $pdo->query('SELECT * FROM project_versions ORDER BY project_id ASC, is_active DESC, version_id ASC')->fetchAll();
    $layers = $pdo->query('SELECT * FROM layers ORDER BY project_id ASC, sort_order ASC, layer_id ASC')->fetchAll();

    $treeCounts = $pdo->query("
        SELECT project_id, version_id, COUNT(*) AS count
        FROM tree_instances
        GROUP BY project_id, version_id
    ")->fetchAll();

    return [
        'projects' => $projects,
        'versions' => $versions,
        'layers' => $layers,
        'tree_counts' => $treeCounts,
        'context' => app_default_context($pdo),
    ];
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $action = app_action($params);
    $now = app_now();

    if ($action === 'list') {
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'create_project') {
        $name = app_string($params, 'name');
        if ($name === '') {
            app_fail('專案名稱不可空白。', 400);
        }
        $slug = app_slug(app_string($params, 'slug', $name));
        $isDefault = app_bool_int($params, 'is_default', 0);
        $centerLon = app_float($params, 'center_lon', (float)app_config()['default_project']['center_lon']);
        $centerLat = app_float($params, 'center_lat', (float)app_config()['default_project']['center_lat']);
        if ($centerLon === null || $centerLat === null || !app_valid_lon_lat($centerLon, $centerLat)) {
            app_fail('專案中心座標不合法。', 400);
        }
        $centerHeight = app_float($params, 'center_height', 420.0) ?? 420.0;
        $cameraJson = app_json_text(app_json_param($params, 'camera', app_config()['default_project']['camera']));

        $pdo->beginTransaction();
        if ($isDefault === 1) {
            $pdo->exec('UPDATE projects SET is_default = 0');
        }
        $stmt = $pdo->prepare("
            INSERT INTO projects
                (name, slug, center_lon, center_lat, center_height, camera_json, cesium_ion_token_key, is_default, created_at, updated_at)
            VALUES
                (:name, :slug, :center_lon, :center_lat, :center_height, :camera_json, :token_key, :is_default, :created_at, :updated_at)
        ");
        $stmt->execute([
            ':name' => $name,
            ':slug' => $slug,
            ':center_lon' => $centerLon,
            ':center_lat' => $centerLat,
            ':center_height' => $centerHeight,
            ':camera_json' => $cameraJson,
            ':token_key' => app_string($params, 'cesium_ion_token_key'),
            ':is_default' => $isDefault,
            ':created_at' => $now,
            ':updated_at' => $now,
        ]);
        $projectId = (int)$pdo->lastInsertId();

        $stmt = $pdo->prepare("
            INSERT INTO project_versions (project_id, name, code, status, is_active, created_at, updated_at)
            VALUES (:project_id, 'V1', 'v1', 'draft', 1, :created_at, :updated_at)
        ");
        $stmt->execute([':project_id' => $projectId, ':created_at' => $now, ':updated_at' => $now]);

        $stmt = $pdo->prepare("
            INSERT INTO layers (project_id, name, layer_type, sort_order, is_visible, created_at, updated_at)
            VALUES (:project_id, '植栽點位', 'trees', 10, 1, :created_at, :updated_at)
        ");
        $stmt->execute([':project_id' => $projectId, ':created_at' => $now, ':updated_at' => $now]);
        $pdo->commit();

        app_json(['ok' => true, 'project_id' => $projectId] + projects_bundle($pdo));
    }

    if ($action === 'update_project') {
        $projectId = app_require_id($params, 'project_id');
        $name = app_string($params, 'name');
        if ($name === '') {
            app_fail('專案名稱不可空白。', 400);
        }
        $centerLon = app_float($params, 'center_lon');
        $centerLat = app_float($params, 'center_lat');
        if ($centerLon === null || $centerLat === null || !app_valid_lon_lat($centerLon, $centerLat)) {
            app_fail('專案中心座標不合法。', 400);
        }
        $isDefault = app_bool_int($params, 'is_default', 0);
        $pdo->beginTransaction();
        if ($isDefault === 1) {
            $pdo->exec('UPDATE projects SET is_default = 0');
        }
        $stmt = $pdo->prepare("
            UPDATE projects
            SET name = :name,
                slug = :slug,
                center_lon = :center_lon,
                center_lat = :center_lat,
                center_height = :center_height,
                camera_json = :camera_json,
                cesium_ion_token_key = :token_key,
                is_default = :is_default,
                updated_at = :updated_at
            WHERE project_id = :project_id
        ");
        $stmt->execute([
            ':project_id' => $projectId,
            ':name' => $name,
            ':slug' => app_slug(app_string($params, 'slug', $name)),
            ':center_lon' => $centerLon,
            ':center_lat' => $centerLat,
            ':center_height' => app_float($params, 'center_height', 0.0) ?? 0.0,
            ':camera_json' => app_json_text(app_json_param($params, 'camera', [])),
            ':token_key' => app_string($params, 'cesium_ion_token_key'),
            ':is_default' => $isDefault,
            ':updated_at' => $now,
        ]);
        $pdo->commit();
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'delete_project') {
        $projectId = app_require_id($params, 'project_id');
        $stmt = $pdo->prepare('DELETE FROM projects WHERE project_id = :project_id');
        $stmt->execute([':project_id' => $projectId]);
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'create_version') {
        $projectId = app_require_id($params, 'project_id');
        $name = app_string($params, 'name');
        if ($name === '') {
            app_fail('版本名稱不可空白。', 400);
        }
        $code = app_slug(app_string($params, 'code', $name));
        $isActive = app_bool_int($params, 'is_active', 0);
        $pdo->beginTransaction();
        if ($isActive === 1) {
            $stmt = $pdo->prepare('UPDATE project_versions SET is_active = 0 WHERE project_id = :project_id');
            $stmt->execute([':project_id' => $projectId]);
        }
        $stmt = $pdo->prepare("
            INSERT INTO project_versions (project_id, name, code, status, is_active, created_at, updated_at)
            VALUES (:project_id, :name, :code, :status, :is_active, :created_at, :updated_at)
        ");
        $stmt->execute([
            ':project_id' => $projectId,
            ':name' => $name,
            ':code' => $code,
            ':status' => app_string($params, 'status', 'draft'),
            ':is_active' => $isActive,
            ':created_at' => $now,
            ':updated_at' => $now,
        ]);
        $pdo->commit();
        app_json(['ok' => true, 'version_id' => (int)$pdo->lastInsertId()] + projects_bundle($pdo));
    }

    if ($action === 'update_version') {
        $versionId = app_require_id($params, 'version_id');
        $projectId = app_require_id($params, 'project_id');
        $isActive = app_bool_int($params, 'is_active', 0);
        $pdo->beginTransaction();
        if ($isActive === 1) {
            $stmt = $pdo->prepare('UPDATE project_versions SET is_active = 0 WHERE project_id = :project_id');
            $stmt->execute([':project_id' => $projectId]);
        }
        $stmt = $pdo->prepare("
            UPDATE project_versions
            SET name = :name, code = :code, status = :status, is_active = :is_active, updated_at = :updated_at
            WHERE version_id = :version_id AND project_id = :project_id
        ");
        $name = app_string($params, 'name');
        $stmt->execute([
            ':version_id' => $versionId,
            ':project_id' => $projectId,
            ':name' => $name,
            ':code' => app_slug(app_string($params, 'code', $name)),
            ':status' => app_string($params, 'status', 'draft'),
            ':is_active' => $isActive,
            ':updated_at' => $now,
        ]);
        $pdo->commit();
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'delete_version') {
        $versionId = app_require_id($params, 'version_id');
        $stmt = $pdo->prepare('DELETE FROM project_versions WHERE version_id = :version_id');
        $stmt->execute([':version_id' => $versionId]);
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'create_layer') {
        $projectId = app_require_id($params, 'project_id');
        $name = app_string($params, 'name');
        if ($name === '') {
            app_fail('圖層名稱不可空白。', 400);
        }
        $stmt = $pdo->prepare("
            INSERT INTO layers (project_id, name, layer_type, sort_order, is_visible, created_at, updated_at)
            VALUES (:project_id, :name, :layer_type, :sort_order, :is_visible, :created_at, :updated_at)
        ");
        $stmt->execute([
            ':project_id' => $projectId,
            ':name' => $name,
            ':layer_type' => app_string($params, 'layer_type', 'trees'),
            ':sort_order' => app_int($params, 'sort_order', 100) ?? 100,
            ':is_visible' => app_bool_int($params, 'is_visible', 1),
            ':created_at' => $now,
            ':updated_at' => $now,
        ]);
        app_json(['ok' => true, 'layer_id' => (int)$pdo->lastInsertId()] + projects_bundle($pdo));
    }

    if ($action === 'update_layer') {
        $layerId = app_require_id($params, 'layer_id');
        $stmt = $pdo->prepare("
            UPDATE layers
            SET name = :name,
                layer_type = :layer_type,
                sort_order = :sort_order,
                is_visible = :is_visible,
                updated_at = :updated_at
            WHERE layer_id = :layer_id
        ");
        $stmt->execute([
            ':layer_id' => $layerId,
            ':name' => app_string($params, 'name'),
            ':layer_type' => app_string($params, 'layer_type', 'trees'),
            ':sort_order' => app_int($params, 'sort_order', 100) ?? 100,
            ':is_visible' => app_bool_int($params, 'is_visible', 1),
            ':updated_at' => $now,
        ]);
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    if ($action === 'delete_layer') {
        $layerId = app_require_id($params, 'layer_id');
        $stmt = $pdo->prepare('DELETE FROM layers WHERE layer_id = :layer_id');
        $stmt->execute([':layer_id' => $layerId]);
        app_json(['ok' => true] + projects_bundle($pdo));
    }

    app_fail('不支援的 action：' . $action, 400);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

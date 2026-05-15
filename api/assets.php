<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function assets_list(PDO $pdo, ?int $projectId): array
{
    if ($projectId === null) {
        return $pdo->query('SELECT * FROM assets ORDER BY kind ASC, is_active DESC, asset_id ASC')->fetchAll();
    }
    $stmt = $pdo->prepare("
        SELECT *
        FROM assets
        WHERE project_id IS NULL OR project_id = :project_id
        ORDER BY kind ASC, is_active DESC, project_id IS NOT NULL DESC, asset_id ASC
    ");
    $stmt->execute([':project_id' => $projectId]);
    return $stmt->fetchAll();
}

try {
    $pdo = app_pdo();
    $params = app_request_data();
    $action = app_action($params);
    $now = app_now();

    if ($action === 'list') {
        $projectId = app_int($params, 'project_id');
        app_json(['ok' => true, 'items' => assets_list($pdo, $projectId)]);
    }

    if ($action === 'create') {
        $name = app_string($params, 'name');
        if ($name === '') {
            app_fail('資產名稱不可空白。', 400);
        }
        $stmt = $pdo->prepare("
            INSERT INTO assets
                (project_id, kind, name, source_type, source_ref, preview_url, default_height, default_scale, metadata_json, is_active, created_at, updated_at)
            VALUES
                (:project_id, :kind, :name, :source_type, :source_ref, :preview_url, :default_height, :default_scale, :metadata_json, :is_active, :created_at, :updated_at)
        ");
        $projectId = app_int($params, 'project_id');
        $stmt->execute([
            ':project_id' => $projectId,
            ':kind' => app_string($params, 'kind', 'tree'),
            ':name' => $name,
            ':source_type' => app_string($params, 'source_type', 'none'),
            ':source_ref' => app_string($params, 'source_ref'),
            ':preview_url' => app_string($params, 'preview_url'),
            ':default_height' => app_float($params, 'default_height', 0.0) ?? 0.0,
            ':default_scale' => app_float($params, 'default_scale', 1.0) ?? 1.0,
            ':metadata_json' => app_json_text(app_json_param($params, 'metadata', [])),
            ':is_active' => app_bool_int($params, 'is_active', 1),
            ':created_at' => $now,
            ':updated_at' => $now,
        ]);
        app_json(['ok' => true, 'asset_id' => (int)$pdo->lastInsertId(), 'items' => assets_list($pdo, $projectId)]);
    }

    if ($action === 'update') {
        $assetId = app_require_id($params, 'asset_id');
        $projectId = app_int($params, 'project_id');
        $stmt = $pdo->prepare("
            UPDATE assets
            SET kind = :kind,
                name = :name,
                source_type = :source_type,
                source_ref = :source_ref,
                preview_url = :preview_url,
                default_height = :default_height,
                default_scale = :default_scale,
                metadata_json = :metadata_json,
                is_active = :is_active,
                updated_at = :updated_at
            WHERE asset_id = :asset_id
        ");
        $stmt->execute([
            ':asset_id' => $assetId,
            ':kind' => app_string($params, 'kind', 'tree'),
            ':name' => app_string($params, 'name'),
            ':source_type' => app_string($params, 'source_type', 'none'),
            ':source_ref' => app_string($params, 'source_ref'),
            ':preview_url' => app_string($params, 'preview_url'),
            ':default_height' => app_float($params, 'default_height', 0.0) ?? 0.0,
            ':default_scale' => app_float($params, 'default_scale', 1.0) ?? 1.0,
            ':metadata_json' => app_json_text(app_json_param($params, 'metadata', [])),
            ':is_active' => app_bool_int($params, 'is_active', 1),
            ':updated_at' => $now,
        ]);
        app_json(['ok' => true, 'items' => assets_list($pdo, $projectId)]);
    }

    if ($action === 'delete') {
        $assetId = app_require_id($params, 'asset_id');
        $projectId = app_int($params, 'project_id');
        $stmt = $pdo->prepare('DELETE FROM assets WHERE asset_id = :asset_id');
        $stmt->execute([':asset_id' => $assetId]);
        app_json(['ok' => true, 'items' => assets_list($pdo, $projectId)]);
    }

    app_fail('不支援的 action：' . $action, 400);
} catch (Throwable $e) {
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

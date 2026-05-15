<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function bootstrap_geometry_column(PDO $pdo, string $table, string $column, string $type): void
{
    $stmt = $pdo->prepare("
        SELECT 1
        FROM geometry_columns
        WHERE f_table_name = :table_name
          AND f_geometry_column = :column_name
    ");
    $stmt->execute([
        ':table_name' => $table,
        ':column_name' => $column,
    ]);
    if ($stmt->fetchColumn() === false) {
        $pdo->query("SELECT AddGeometryColumn('{$table}', '{$column}', 4326, '{$type}', 'XY')");
    }
}

function bootstrap_spatial_index(PDO $pdo, string $table, string $column): void
{
    $indexName = 'idx_' . $table . '_' . $column;
    $stmt = $pdo->prepare("SELECT 1 FROM sqlite_master WHERE name = :name");
    $stmt->execute([':name' => $indexName]);
    if ($stmt->fetchColumn() === false) {
        try {
            $pdo->query("SELECT CreateSpatialIndex('{$table}', '{$column}')");
        } catch (Throwable $e) {
            app_log('bootstrap_db', "空間索引略過：{$table}.{$column} / " . $e->getMessage());
        }
    }
}

function bootstrap_insert_layer(PDO $pdo, int $projectId, string $name, string $type, int $sortOrder, string $now): void
{
    $stmt = $pdo->prepare("
        SELECT 1
        FROM layers
        WHERE project_id = :project_id
          AND layer_type = :layer_type
        LIMIT 1
    ");
    $stmt->execute([':project_id' => $projectId, ':layer_type' => $type]);
    if ($stmt->fetchColumn() !== false) {
        return;
    }

    $stmt = $pdo->prepare("
        INSERT INTO layers
            (project_id, name, layer_type, sort_order, is_visible, created_at, updated_at)
        VALUES
            (:project_id, :name, :layer_type, :sort_order, 1, :created_at, :updated_at)
    ");
    $stmt->execute([
        ':project_id' => $projectId,
        ':name' => $name,
        ':layer_type' => $type,
        ':sort_order' => $sortOrder,
        ':created_at' => $now,
        ':updated_at' => $now,
    ]);
}

function bootstrap_insert_asset(PDO $pdo, int $projectId, string $kind, string $name, string $color, float $height, float $scale, array $meta, string $now): void
{
    $stmt = $pdo->prepare("
        SELECT 1
        FROM assets
        WHERE project_id = :project_id
          AND kind = :kind
          AND name = :name
        LIMIT 1
    ");
    $stmt->execute([':project_id' => $projectId, ':kind' => $kind, ':name' => $name]);
    if ($stmt->fetchColumn() !== false) {
        return;
    }

    $stmt = $pdo->prepare("
        INSERT INTO assets
            (project_id, kind, name, source_type, source_ref, preview_url, default_height, default_scale, metadata_json, is_active, created_at, updated_at)
        VALUES
            (:project_id, :kind, :name, 'none', '', '', :default_height, :default_scale, :metadata_json, 1, :created_at, :updated_at)
    ");
    $stmt->execute([
        ':project_id' => $projectId,
        ':kind' => $kind,
        ':name' => $name,
        ':default_height' => $height,
        ':default_scale' => $scale,
        ':metadata_json' => app_json_text(array_merge(['color' => $color], $meta)),
        ':created_at' => $now,
        ':updated_at' => $now,
    ]);
}

function bootstrap_ensure_demo_catalog(PDO $pdo, int $projectId): void
{
    $now = app_now();
    bootstrap_insert_layer($pdo, $projectId, '植栽點位', 'trees', 10, $now);
    bootstrap_insert_layer($pdo, $projectId, '散佈區', 'scatter', 20, $now);
    bootstrap_insert_layer($pdo, $projectId, '建物量體', 'building', 30, $now);
    bootstrap_insert_layer($pdo, $projectId, '水面效果', 'water', 40, $now);
    bootstrap_insert_layer($pdo, $projectId, '道路步道', 'road', 50, $now);
    bootstrap_insert_layer($pdo, $projectId, '地表貼皮', 'ground', 60, $now);
    bootstrap_insert_layer($pdo, $projectId, '設施物件', 'object', 70, $now);
    bootstrap_insert_layer($pdo, $projectId, 'QC 註解預留', 'annotations', 90, $now);

    bootstrap_insert_asset($pdo, $projectId, 'tree', '預設行道樹', '#2f8f46', 7.0, 1.0, [], $now);
    bootstrap_insert_asset($pdo, $projectId, 'tree', '高大喬木', '#1f6f3a', 11.0, 1.2, [], $now);
    bootstrap_insert_asset($pdo, $projectId, 'tree', '河岸灌木', '#75a843', 2.2, 0.65, [], $now);
    bootstrap_insert_asset($pdo, $projectId, 'building', '白模建物量體', '#d9d0bd', 18.0, 1.0, ['opacity' => 0.82], $now);
    bootstrap_insert_asset($pdo, $projectId, 'water', '水面材質', '#2aa7c9', 0.0, 1.0, ['opacity' => 0.45], $now);
    bootstrap_insert_asset($pdo, $projectId, 'road', '道路/步道材質', '#656a6d', 0.0, 1.0, ['opacity' => 0.78], $now);
    bootstrap_insert_asset($pdo, $projectId, 'ground', '草地貼皮', '#74a05f', 0.0, 1.0, ['opacity' => 0.55], $now);
    bootstrap_insert_asset($pdo, $projectId, 'object', '一般設施點位', '#e3b44b', 2.5, 1.0, ['opacity' => 0.9], $now);
}

function bootstrap_seed(PDO $pdo): void
{
    $count = (int)$pdo->query('SELECT COUNT(*) FROM projects')->fetchColumn();
    if ($count > 0) {
        $projectId = (int)$pdo->query('SELECT project_id FROM projects ORDER BY is_default DESC, project_id ASC LIMIT 1')->fetchColumn();
        bootstrap_ensure_demo_catalog($pdo, $projectId);
        return;
    }

    $now = app_now();
    $default = app_config()['default_project'];
    $cameraJson = app_json_text($default['camera']);

    $stmt = $pdo->prepare("
        INSERT INTO projects
            (name, slug, center_lon, center_lat, center_height, camera_json, is_default, created_at, updated_at)
        VALUES
            (:name, :slug, :center_lon, :center_lat, :center_height, :camera_json, 1, :created_at, :updated_at)
    ");
    $stmt->execute([
        ':name' => $default['name'],
        ':slug' => $default['slug'],
        ':center_lon' => $default['center_lon'],
        ':center_lat' => $default['center_lat'],
        ':center_height' => $default['center_height'],
        ':camera_json' => $cameraJson,
        ':created_at' => $now,
        ':updated_at' => $now,
    ]);
    $projectId = (int)$pdo->lastInsertId();

    $stmt = $pdo->prepare("
        INSERT INTO project_versions
            (project_id, name, code, status, is_active, created_at, updated_at)
        VALUES
            (:project_id, 'V1 植栽試作', 'v1-planting', 'draft', 1, :created_at, :updated_at)
    ");
    $stmt->execute([':project_id' => $projectId, ':created_at' => $now, ':updated_at' => $now]);
    $versionId = (int)$pdo->lastInsertId();

    bootstrap_ensure_demo_catalog($pdo, $projectId);
    $treeLayerId = (int)$pdo->query("SELECT layer_id FROM layers WHERE project_id = {$projectId} AND layer_type = 'trees' LIMIT 1")->fetchColumn();

    $assetId = (int)$pdo->query("SELECT asset_id FROM assets WHERE project_id = {$projectId} ORDER BY asset_id LIMIT 1")->fetchColumn();

    $sampleTrees = [
        ['示範樹 01', 121.41695, 25.17415, 0, 1.0, 12],
        ['示範樹 02', 121.41726, 25.17402, 0, 1.1, 48],
        ['示範樹 03', 121.41758, 25.17386, 0, 0.95, 102],
        ['示範樹 04', 121.41790, 25.17371, 0, 1.2, 156],
        ['示範樹 05', 121.41818, 25.17352, 0, 0.9, 211],
        ['示範樹 06', 121.41662, 25.17345, 0, 1.0, 275],
    ];
    $stmt = $pdo->prepare("
        INSERT INTO tree_instances
            (project_id, version_id, layer_id, asset_id, name, lon, lat, height_m, scale, rotation_deg, source, properties_json, created_at, updated_at, geom)
        VALUES
            (:project_id, :version_id, :layer_id, :asset_id, :name, :lon, :lat, :height_m, :scale, :rotation_deg, 'seed', '{}', :created_at, :updated_at, GeomFromText(:wkt, 4326))
    ");
    foreach ($sampleTrees as $tree) {
        $stmt->execute([
            ':project_id' => $projectId,
            ':version_id' => $versionId,
            ':layer_id' => $treeLayerId,
            ':asset_id' => $assetId,
            ':name' => $tree[0],
            ':lon' => $tree[1],
            ':lat' => $tree[2],
            ':height_m' => $tree[3],
            ':scale' => $tree[4],
            ':rotation_deg' => $tree[5],
            ':created_at' => $now,
            ':updated_at' => $now,
            ':wkt' => 'POINT(' . $tree[1] . ' ' . $tree[2] . ')',
        ]);
    }
}

try {
    $config = app_config();
    app_ensure_dir(dirname($config['db_path']));
    app_ensure_dir($config['log_dir']);
    app_ensure_dir($config['import_dir']);

    app_log('bootstrap_db', '開始建立/更新 SQLite DB：' . $config['db_path']);
    $pdo = app_open_pdo($config['db_path']);

    if (!app_has_table($pdo, 'spatial_ref_sys')) {
        $pdo->exec('SELECT InitSpatialMetadata(1)');
    }

    $schemaPath = app_root() . DIRECTORY_SEPARATOR . 'sql' . DIRECTORY_SEPARATOR . '00_schema.sql';
    $schema = file_get_contents($schemaPath);
    if ($schema === false) {
        throw new RuntimeException("無法讀取 schema：{$schemaPath}");
    }

    $pdo->exec($schema);
    bootstrap_geometry_column($pdo, 'tree_instances', 'geom', 'POINT');
    bootstrap_geometry_column($pdo, 'scatter_areas', 'geom', 'POLYGON');
    bootstrap_geometry_column($pdo, 'scene_items', 'geom', 'GEOMETRY');
    bootstrap_geometry_column($pdo, 'annotations', 'geom', 'POINT');
    bootstrap_spatial_index($pdo, 'tree_instances', 'geom');
    bootstrap_spatial_index($pdo, 'scatter_areas', 'geom');
    bootstrap_spatial_index($pdo, 'scene_items', 'geom');
    bootstrap_spatial_index($pdo, 'annotations', 'geom');
    bootstrap_seed($pdo);

    $tables = $pdo->query("
        SELECT name
        FROM sqlite_master
        WHERE type IN ('table', 'index', 'trigger')
        ORDER BY type, name
    ")->fetchAll(PDO::FETCH_COLUMN);

    $message = '完成，資料庫物件數：' . count($tables);
    app_log('bootstrap_db', $message);
    echo $message . PHP_EOL;
    exit(0);
} catch (Throwable $e) {
    app_log('bootstrap_db', '失敗：' . $e->getMessage());
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}

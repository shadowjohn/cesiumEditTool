<?php
declare(strict_types=1);

function app_root(): string
{
    return dirname(__DIR__);
}

function app_config(): array
{
    static $config = null;
    if ($config === null) {
        $config = require app_root() . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'app.php';
    }
    return $config;
}

function app_now(): string
{
    return date('Y-m-d H:i:s');
}

function app_ensure_dir(string $path): void
{
    if (!is_dir($path) && !mkdir($path, 0775, true) && !is_dir($path)) {
        throw new RuntimeException("無法建立目錄：{$path}");
    }
}

function app_log(string $name, string $message): void
{
    $config = app_config();
    app_ensure_dir($config['log_dir']);
    $line = '[' . app_now() . '] ' . $message . PHP_EOL;
    file_put_contents($config['log_dir'] . DIRECTORY_SEPARATOR . $name . '.log', $line, FILE_APPEND);
}

function app_db_path(): string
{
    return (string)app_config()['db_path'];
}

function app_open_pdo(?string $dbPath = null): PDO
{
    $path = $dbPath ?: app_db_path();
    $pdo = new PDO('sqlite:' . $path);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('PRAGMA trusted_schema = ON');
    app_load_spatialite($pdo);
    return $pdo;
}

function app_pdo(bool $requireDb = true): PDO
{
    $dbPath = app_db_path();
    if ($requireDb && !is_file($dbPath)) {
        app_json([
            'ok' => false,
            'error' => '找不到資料庫，請先執行 scripts/bootstrap_db.php',
            'db_path' => $dbPath,
        ], 500);
    }
    return app_open_pdo($dbPath);
}

function app_load_spatialite(PDO $pdo): void
{
    try {
        $pdo->query('SELECT spatialite_version()')->fetchColumn();
        return;
    } catch (Throwable) {
        // 先試探是否已載入，失敗才載入 DLL；避免重複載入造成不同 PHP 環境警告。
    }

    $ext = str_replace("'", "''", (string)app_config()['spatialite_extension']);
    $pdo->query("SELECT load_extension('{$ext}')");
}

function app_has_table(PDO $pdo, string $table): bool
{
    $stmt = $pdo->prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = :name");
    $stmt->execute([':name' => $table]);
    return $stmt->fetchColumn() !== false;
}

function app_json(array $payload, int $statusCode = 200): never
{
    if (PHP_SAPI !== 'cli') {
        http_response_code($statusCode);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    echo PHP_EOL;
    exit($statusCode >= 400 ? 1 : 0);
}

function app_fail(string $message, int $statusCode = 400, array $extra = []): never
{
    app_json(array_merge(['ok' => false, 'error' => $message], $extra), $statusCode);
}

function app_request_data(): array
{
    if (PHP_SAPI === 'cli') {
        global $argv;
        $params = [];
        foreach (array_slice($argv ?? [], 1) as $arg) {
            $arg = ltrim((string)$arg, '-');
            if (str_contains($arg, '=')) {
                [$key, $value] = explode('=', $arg, 2);
                $params[$key] = $value;
            }
        }
        return $params;
    }

    $data = $_GET;
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
        if (str_contains($contentType, 'application/json')) {
            $raw = file_get_contents('php://input');
            $json = $raw !== false && trim($raw) !== '' ? json_decode($raw, true) : [];
            if (!is_array($json)) {
                app_fail('JSON 格式不合法。', 400);
            }
            $data = array_merge($data, $json);
        } else {
            $data = array_merge($data, $_POST);
        }
    }
    return $data;
}

function app_action(array $params, string $default = 'list'): string
{
    return trim((string)($params['action'] ?? $default));
}

function app_string(array $params, string $key, string $default = ''): string
{
    return trim((string)($params[$key] ?? $default));
}

function app_float(array $params, string $key, ?float $default = null): ?float
{
    if (!isset($params[$key]) || trim((string)$params[$key]) === '') {
        return $default;
    }
    return is_numeric($params[$key]) ? (float)$params[$key] : $default;
}

function app_int(array $params, string $key, ?int $default = null, ?int $min = null, ?int $max = null): ?int
{
    if (!isset($params[$key]) || trim((string)$params[$key]) === '') {
        return $default;
    }
    if (!is_numeric($params[$key])) {
        return $default;
    }
    $value = (int)$params[$key];
    if ($min !== null) {
        $value = max($min, $value);
    }
    if ($max !== null) {
        $value = min($max, $value);
    }
    return $value;
}

function app_bool_int(array $params, string $key, int $default = 0): int
{
    if (!isset($params[$key])) {
        return $default;
    }
    $value = $params[$key];
    if (is_bool($value)) {
        return $value ? 1 : 0;
    }
    return in_array(strtolower((string)$value), ['1', 'true', 'yes', 'on'], true) ? 1 : 0;
}

function app_json_param(array $params, string $key, array $default = []): array
{
    $value = $params[$key] ?? null;
    if (is_array($value)) {
        return $value;
    }
    if ($value === null || trim((string)$value) === '') {
        return $default;
    }
    $decoded = json_decode((string)$value, true);
    return is_array($decoded) ? $decoded : $default;
}

function app_json_text(mixed $value): string
{
    return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function app_require_id(array $params, string $key): int
{
    $id = app_int($params, $key, null, 1);
    if ($id === null) {
        app_fail("缺少或不合法的 {$key}。", 400);
    }
    return $id;
}

function app_slug(string $value): string
{
    $value = strtolower(trim($value));
    $value = preg_replace('/[^a-z0-9\-]+/u', '-', $value) ?? $value;
    $value = trim($value, '-');
    return $value !== '' ? $value : 'project-' . date('YmdHis');
}

function app_valid_lon_lat(float $lon, float $lat): bool
{
    return $lon >= -180 && $lon <= 180 && $lat >= -90 && $lat <= 90;
}

function app_coord_from_input(PDO $pdo, array $row): ?array
{
    $lon = app_float($row, 'lon');
    $lat = app_float($row, 'lat');
    if ($lon !== null && $lat !== null && app_valid_lon_lat($lon, $lat)) {
        return ['lon' => $lon, 'lat' => $lat, 'epsg' => 4326];
    }

    $x = app_float($row, 'x');
    $y = app_float($row, 'y');
    $epsg = app_int($row, 'epsg', 4326);
    if ($x === null || $y === null || $epsg === null) {
        return null;
    }

    if ($epsg === 4326 && app_valid_lon_lat($x, $y)) {
        return ['lon' => $x, 'lat' => $y, 'epsg' => 4326];
    }

    if ($epsg === 3826) {
        $stmt = $pdo->prepare("
            SELECT
                X(Transform(GeomFromText(:wkt, 3826), 4326)) AS lon,
                Y(Transform(GeomFromText(:wkt, 3826), 4326)) AS lat
        ");
        // PDO SQLite 會把 execute(array) 的數值參數綁成字串，MakePoint 在部分 SpatiaLite 組合會回 0；WKT 最穩。
        $stmt->execute([':wkt' => 'POINT(' . $x . ' ' . $y . ')']);
        $coord = $stmt->fetch();
        if ($coord && app_valid_lon_lat((float)$coord['lon'], (float)$coord['lat'])) {
            return ['lon' => (float)$coord['lon'], 'lat' => (float)$coord['lat'], 'epsg' => 3826];
        }
    }

    return null;
}

function app_default_context(PDO $pdo): array
{
    $project = $pdo->query('SELECT * FROM projects ORDER BY is_default DESC, project_id ASC LIMIT 1')->fetch();
    if (!$project) {
        app_fail('尚未建立專案，請先執行 scripts/bootstrap_db.php。', 500);
    }

    $stmt = $pdo->prepare('SELECT * FROM project_versions WHERE project_id = :project_id ORDER BY is_active DESC, version_id ASC LIMIT 1');
    $stmt->execute([':project_id' => $project['project_id']]);
    $version = $stmt->fetch();

    $stmt = $pdo->prepare('SELECT * FROM layers WHERE project_id = :project_id ORDER BY sort_order ASC, layer_id ASC LIMIT 1');
    $stmt->execute([':project_id' => $project['project_id']]);
    $layer = $stmt->fetch();

    $stmt = $pdo->prepare("
        SELECT *
        FROM assets
        WHERE kind = 'tree'
          AND is_active = 1
          AND (project_id IS NULL OR project_id = :project_id)
        ORDER BY project_id IS NOT NULL DESC, asset_id ASC
        LIMIT 1
    ");
    $stmt->execute([':project_id' => $project['project_id']]);
    $asset = $stmt->fetch();

    return [
        'project' => $project,
        'version' => $version,
        'layer' => $layer,
        'asset' => $asset,
    ];
}

function app_tree_select_sql(): string
{
    return "
        SELECT
            t.tree_id, t.project_id, t.version_id, t.layer_id, t.asset_id, t.scatter_area_id,
            t.name, t.lon, t.lat, t.height_m, t.scale, t.rotation_deg,
            t.trunk_diameter_m, t.crown_radius_m, t.source, t.properties_json,
            t.created_at, t.updated_at,
            a.name AS asset_name, a.kind AS asset_kind, a.source_type, a.source_ref,
            a.default_height, a.default_scale, a.metadata_json AS asset_metadata_json,
            l.name AS layer_name
        FROM tree_instances t
        JOIN assets a ON a.asset_id = t.asset_id
        JOIN layers l ON l.layer_id = t.layer_id
    ";
}

function app_tree_by_id(PDO $pdo, int $treeId): ?array
{
    $stmt = $pdo->prepare(app_tree_select_sql() . ' WHERE t.tree_id = :tree_id');
    $stmt->execute([':tree_id' => $treeId]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function app_wkt_polygon(array $points): string
{
    if (count($points) < 3) {
        app_fail('polygon 至少需要 3 個點。', 400);
    }
    $coords = [];
    foreach ($points as $point) {
        if (!is_array($point) || count($point) < 2) {
            app_fail('polygon 點位格式不合法。', 400);
        }
        $lon = (float)$point[0];
        $lat = (float)$point[1];
        if (!app_valid_lon_lat($lon, $lat)) {
            app_fail('polygon 包含不合法座標。', 400);
        }
        $coords[] = $lon . ' ' . $lat;
    }
    if ($coords[0] !== $coords[count($coords) - 1]) {
        $coords[] = $coords[0];
    }
    return 'POLYGON((' . implode(',', $coords) . '))';
}

function app_wkt_linestring(array $points): string
{
    if (count($points) < 2) {
        app_fail('linestring 至少需要 2 個點。', 400);
    }
    $coords = [];
    foreach ($points as $point) {
        if (!is_array($point) || count($point) < 2) {
            app_fail('linestring 點位格式不合法。', 400);
        }
        $lon = (float)$point[0];
        $lat = (float)$point[1];
        if (!app_valid_lon_lat($lon, $lat)) {
            app_fail('linestring 包含不合法座標。', 400);
        }
        $coords[] = $lon . ' ' . $lat;
    }
    return 'LINESTRING(' . implode(',', $coords) . ')';
}

function app_geometry_from_params(array $params): array
{
    $geometryType = strtoupper(app_string($params, 'geometry_type', 'POINT'));
    if ($geometryType === 'POINT') {
        $lon = app_float($params, 'lon');
        $lat = app_float($params, 'lat');
        if ($lon === null || $lat === null || !app_valid_lon_lat($lon, $lat)) {
            app_fail('點位座標不合法。', 400);
        }
        return [
            'geometry_type' => 'POINT',
            'wkt' => 'POINT(' . $lon . ' ' . $lat . ')',
            'lon' => $lon,
            'lat' => $lat,
        ];
    }

    $points = app_json_param($params, 'coordinates');
    if ($geometryType === 'LINESTRING') {
        $wkt = app_wkt_linestring($points);
    } elseif ($geometryType === 'POLYGON') {
        $wkt = app_wkt_polygon($points);
    } else {
        app_fail('不支援的 geometry_type：' . $geometryType, 400);
    }

    $sumLon = 0.0;
    $sumLat = 0.0;
    $count = 0;
    foreach ($points as $point) {
        if (!is_array($point) || count($point) < 2) {
            continue;
        }
        $sumLon += (float)$point[0];
        $sumLat += (float)$point[1];
        $count++;
    }

    return [
        'geometry_type' => $geometryType,
        'wkt' => $wkt,
        'lon' => $count > 0 ? $sumLon / $count : 0.0,
        'lat' => $count > 0 ? $sumLat / $count : 0.0,
    ];
}

function app_area_m2(PDO $pdo, string $wkt): float
{
    $stmt = $pdo->prepare('SELECT Area(Transform(GeomFromText(:wkt, 4326), 3826)) AS area_m2');
    $stmt->execute([':wkt' => $wkt]);
    return max(0.0, (float)$stmt->fetchColumn());
}

function app_csv_headers(array $headers): array
{
    $out = [];
    foreach ($headers as $idx => $header) {
        $key = strtolower(trim((string)$header));
        $key = preg_replace('/^\xEF\xBB\xBF/', '', $key) ?? $key;
        $out[$idx] = $key;
    }
    return $out;
}

function app_download_headers(string $filename, string $contentType): void
{
    if (PHP_SAPI !== 'cli') {
        header('Content-Type: ' . $contentType);
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        header('Cache-Control: no-store');
    }
}

function app_scene_item_select_sql(): string
{
    return "
        SELECT
            s.item_id, s.project_id, s.version_id, s.layer_id, s.asset_id,
            s.item_type, s.geometry_type, s.name, s.lon, s.lat,
            s.height_m, s.width_m, s.length_m, s.depth_m, s.scale, s.rotation_deg,
            s.color, s.opacity, s.source, s.properties_json,
            s.created_at, s.updated_at,
            AsGeoJSON(s.geom) AS geometry_json,
            a.name AS asset_name, a.kind AS asset_kind, a.source_type, a.source_ref,
            a.metadata_json AS asset_metadata_json,
            l.name AS layer_name
        FROM scene_items s
        JOIN assets a ON a.asset_id = s.asset_id
        JOIN layers l ON l.layer_id = s.layer_id
    ";
}

function app_scene_item_by_id(PDO $pdo, int $itemId): ?array
{
    $stmt = $pdo->prepare(app_scene_item_select_sql() . ' WHERE s.item_id = :item_id');
    $stmt->execute([':item_id' => $itemId]);
    $row = $stmt->fetch();
    return $row ?: null;
}

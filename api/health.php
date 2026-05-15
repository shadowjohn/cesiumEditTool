<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

try {
    $dbExists = is_file(app_db_path());
    $spatialite = null;
    if ($dbExists) {
        $pdo = app_pdo();
        $spatialite = $pdo->query('SELECT spatialite_version()')->fetchColumn();
    }

    app_json([
        'ok' => true,
        'db_exists' => $dbExists,
        'db_path' => app_db_path(),
        'spatialite_version' => $spatialite,
        'config' => [
            'app_name' => app_config()['app_name'],
            'cesium_version' => app_config()['cesium_version'],
            'has_ion_token' => app_config()['cesium_ion_token'] !== '',
        ],
    ]);
} catch (Throwable $e) {
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

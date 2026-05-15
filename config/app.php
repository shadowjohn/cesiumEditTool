<?php
declare(strict_types=1);

$root = dirname(__DIR__);

return [
    'app_name' => 'CesiumEditTool',
    'db_path' => $root . DIRECTORY_SEPARATOR . 'db' . DIRECTORY_SEPARATOR . 'cesium_edit.sqlite',
    'log_dir' => $root . DIRECTORY_SEPARATOR . 'logs',
    'import_dir' => $root . DIRECTORY_SEPARATOR . 'data' . DIRECTORY_SEPARATOR . 'imports',
    'spatialite_extension' => getenv('SPATIALITE_EXTENSION') ?: 'mod_spatialite.dll',
    'cesium_version' => '1.119',
    'cesium_ion_token' => getenv('CESIUM_ION_TOKEN') ?: '',
    'building_sources' => [
        'new_taipei_113' => [
            'name' => '新北市 113 年三維建物',
            'wms_id' => 8418,
            'identity_url' => 'https://3wa.tw/easymap_server/identity.php',
            'default_limit' => 350,
            'max_limit' => 1200,
        ],
    ],
    'default_project' => [
        'name' => '淡江大橋示範專案',
        'slug' => 'danjiang-bridge-demo',
        'center_lon' => 121.4174,
        'center_lat' => 25.1737,
        'center_height' => 420.0,
        'camera' => [
            'heading' => 0.0,
            'pitch' => -90.0,
            'range' => 12000.0,
        ],
    ],
];

<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function model_asset_allowlist(): array
{
    return [
        17 => ['name' => 'Duke390', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/17/17_draco.glb'],
        18 => ['name' => 'NSR150', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/18/18_draco.glb'],
        19 => ['name' => '唐老師', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/19/19_draco.glb'],
        29 => ['name' => '三輪機車', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/29/29_draco.glb'],
        30 => ['name' => 'VR150', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/30/30_draco.glb'],
        35 => ['name' => '簡約樹1', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/35/35_draco.glb'],
        36 => ['name' => '簡約樹2', 'url' => 'https://3wa.tw/demo/php/map/3D/gltftodracoglb/uploads/36/36_draco.glb'],
    ];
}

function model_asset_download(string $url): string
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch === false) {
            app_fail('無法初始化模型下載。', 500);
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 35,
            CURLOPT_USERAGENT => 'CesiumEditTool/1.0',
        ]);
        $body = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if (!is_string($body) || $body === '' || $httpCode < 200 || $httpCode >= 300) {
            app_log('model_asset', "下載模型失敗 HTTP {$httpCode}: {$url} {$err}");
            app_fail('模型來源暫時無法讀取。', 502, ['http_code' => $httpCode]);
        }
        return $body;
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => 35,
            'header' => "User-Agent: CesiumEditTool/1.0\r\n",
        ],
    ]);
    $body = file_get_contents($url, false, $context);
    if (!is_string($body) || $body === '') {
        app_log('model_asset', "下載模型失敗 file_get_contents: {$url}");
        app_fail('模型來源暫時無法讀取。', 502);
    }
    return $body;
}

try {
    $params = app_request_data();
    $id = app_int($params, 'id', null, 1);
    $assets = model_asset_allowlist();
    if ($id === null || !isset($assets[$id])) {
        app_fail('模型 id 不在展示白名單。', 404);
    }

    $asset = $assets[$id];
    $body = model_asset_download($asset['url']);

    if (PHP_SAPI !== 'cli') {
        header('Content-Type: model/gltf-binary');
        header('Content-Length: ' . strlen($body));
        header('Cache-Control: public, max-age=86400');
        header('Access-Control-Allow-Origin: *');
        header('X-Cesium-Edit-Asset-Id: ' . $id);
    }

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') {
        echo $body;
    }
} catch (Throwable $e) {
    app_log('model_asset', $e->getMessage());
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

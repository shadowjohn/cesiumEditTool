<?php
declare(strict_types=1);

require __DIR__ . '/../inc/include.php';

function buildings_source(array $params): array
{
    $sources = app_config()['building_sources'] ?? [];
    $sourceKey = app_string($params, 'source', 'new_taipei_113');
    if (!isset($sources[$sourceKey]) || !is_array($sources[$sourceKey])) {
        app_fail('不支援的建物來源：' . $sourceKey, 400);
    }
    return array_merge(['key' => $sourceKey], $sources[$sourceKey]);
}

function buildings_http_get(string $url, int $timeoutSec = 18): string
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_USERAGENT => 'CesiumEditTool/1.0',
        ]);
        $body = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($body === false || $status >= 400) {
            throw new RuntimeException('建物服務讀取失敗：HTTP ' . $status . ' ' . $error);
        }
        return (string)$body;
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => $timeoutSec,
            'header' => "User-Agent: CesiumEditTool/1.0\r\n",
        ],
    ]);
    $body = file_get_contents($url, false, $context);
    if ($body === false) {
        throw new RuntimeException('建物服務讀取失敗。');
    }
    return (string)$body;
}

try {
    $params = app_request_data();
    $action = app_action($params, 'query');
    if ($action !== 'query') {
        app_fail('不支援的 action：' . $action, 400);
    }

    $source = buildings_source($params);
    $lon = app_float($params, 'lon');
    $lat = app_float($params, 'lat');
    if ($lon === null || $lat === null || !app_valid_lon_lat($lon, $lat)) {
        app_fail('缺少或不合法的 lon/lat。', 400);
    }

    $maxLimit = (int)($source['max_limit'] ?? 1200);
    $limit = app_int($params, 'limit', (int)($source['default_limit'] ?? 350), 1, $maxLimit);
    $wmsId = app_int($params, 'wms_id', (int)($source['wms_id'] ?? 8418), 1);
    $query = http_build_query([
        'mode' => 'identity',
        'wms_id' => $wmsId,
        'lon' => sprintf('%.8F', $lon),
        'lat' => sprintf('%.8F', $lat),
        'limit' => $limit,
    ]);
    $url = rtrim((string)$source['identity_url'], '?') . '?' . $query;
    $json = json_decode(buildings_http_get($url), true);
    if (!is_array($json)) {
        app_fail('建物服務回應不是合法 JSON。', 502);
    }
    $json['ok'] = true;
    $json['_proxy'] = true;
    $json['_source'] = [
        'key' => $source['key'],
        'name' => $source['name'] ?? $source['key'],
        'wms_id' => $wmsId,
    ];
    app_json($json);
} catch (Throwable $e) {
    app_log('buildings', $e->getMessage());
    app_json(['ok' => false, 'error' => $e->getMessage()], 500);
}

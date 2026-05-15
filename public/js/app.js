/* global Cesium, bootstrap, lucide */
(function () {
    'use strict';

    const boot = window.CesiumEditBoot || {};
    const apiBase = boot.apiBase || 'api';
    const sceneTypeMeta = {
        building: { label: '建物量體', geometry: 'POINT', color: '#d9d0bd', opacity: 0.82, width: 28, length: 22, height: 18 },
        water: { label: '水面', geometry: 'POLYGON', color: '#2aa7c9', opacity: 0.45, width: 40, length: 40, height: 0 },
        road: { label: '道路/步道', geometry: 'LINESTRING', color: '#656a6d', opacity: 0.78, width: 8, length: 10, height: 0 },
        ground: { label: '地表貼皮', geometry: 'POLYGON', color: '#74a05f', opacity: 0.55, width: 40, length: 40, height: 0 },
        object: { label: '設施物件', geometry: 'POINT', color: '#e3b44b', opacity: 0.9, width: 8, length: 8, height: 3 }
    };
    const buildingSourceMeta = boot.buildingSources && boot.buildingSources.new_taipei_113
        ? boot.buildingSources.new_taipei_113
        : {
            name: '新北市 113 年三維建物',
            wms_id: 8418,
            identity_url: 'https://3wa.tw/easymap_server/identity.php',
            default_limit: 350,
            max_limit: 1200
        };
    const presentationModelAssets = {
        vehicles: [
            { id: 18, name: 'NSR150', scale: 2.45, minimumPixelSize: 34, speedBonus: 12, lift: 21, headingOffsetDeg: 0, color: '#ef4444' },
            { id: 17, name: 'Duke390', scale: 2.55, minimumPixelSize: 34, speedBonus: 14, lift: 21, headingOffsetDeg: 0, color: '#f8fafc' },
            { id: 19, name: '唐老師', scale: 2.25, minimumPixelSize: 32, speedBonus: 4, lift: 21, headingOffsetDeg: 0, color: '#f59e0b' },
            { id: 29, name: '三輪機車', scale: 2.6, minimumPixelSize: 36, speedBonus: 0, lift: 21, headingOffsetDeg: 0, color: '#22c55e' },
            { id: 30, name: 'VR150', scale: 2.45, minimumPixelSize: 34, speedBonus: 10, lift: 21, headingOffsetDeg: 0, color: '#38bdf8' }
        ],
        trees: [
            { id: 35, name: '簡約樹1', scale: 3.5, minimumPixelSize: 18 },
            { id: 36, name: '簡約樹2', scale: 3.9, minimumPixelSize: 18 }
        ],
        people: [
            { id: 19, name: '橋面行人', scale: 1.15, minimumPixelSize: 22, lift: 24.5, headingOffsetDeg: 0, color: '#fbbf24' }
        ]
    };
    const state = {
        viewer: null,
        mode: 'select',
        project: null,
        version: null,
        layers: [],
        assets: [],
        trees: [],
        sceneItems: [],
        treeEntities: new Map(),
        sceneEntities: new Map(),
        externalBuildings: [],
        externalBuildingEntities: [],
        externalBuildingRenderedCount: 0,
        previewEntities: [],
        drawingPoints: [],
        drawingEntity: null,
        sceneDraftPoints: [],
        sceneDraftEntity: null,
        presentationActive: false,
        presentationEntities: [],
        presentationHiddenEntities: [],
        trafficCallbacks: [],
        presentationAnimators: [],
        presentationAnimationFrameId: null,
        presentationStartMs: 0,
        presentationLastFrameMs: 0,
        savedCamera: null,
        selectedTreeId: null,
        selectedSceneItemId: null,
        tileReady: false
    };

    window.dialogMyBoxOn = function (message, title, type) {
        const toastId = 'toast-' + Date.now();
        const tone = type === 'error' ? 'text-danger' : (type === 'success' ? 'text-success' : 'text-info');
        const html = `
            <div id="${toastId}" class="toast" role="status" aria-live="polite" aria-atomic="true">
                <div class="toast-header">
                    <strong class="me-auto ${tone}">${escapeHtml(title || '訊息')}</strong>
                    <button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="Close"></button>
                </div>
                <div class="toast-body">${escapeHtml(message)}</div>
            </div>`;
        $('#toastHost').append(html);
        const el = document.getElementById(toastId);
        const toast = new bootstrap.Toast(el, { delay: 4200 });
        el.addEventListener('hidden.bs.toast', () => el.remove());
        toast.show();
    };

    window.myAjax_async_json = function (url, data, options) {
        const opt = options || {};
        const isFormData = data instanceof FormData;
        setSaving('Working');
        return $.ajax({
            url: url,
            method: opt.method || 'POST',
            data: data || {},
            dataType: 'json',
            crossDomain: opt.crossDomain === true || /^https?:\/\//i.test(url),
            processData: !isFormData,
            contentType: isFormData ? false : 'application/x-www-form-urlencoded; charset=UTF-8',
            timeout: opt.timeout || 45000
        }).then(function (resp) {
            setSaving('Ready');
            if (!resp || resp.ok === false) {
                const message = resp && resp.error ? resp.error : 'API 回應不合法';
                if (!opt.silent) {
                    window.dialogMyBoxOn(message, '失敗', 'error');
                }
                throw new Error(message);
            }
            return resp;
        }).catch(function (xhr) {
            setSaving('Error');
            const message = xhr && xhr.responseJSON && xhr.responseJSON.error ? xhr.responseJSON.error : (xhr.message || '連線失敗');
            if (!opt.silent) {
                window.dialogMyBoxOn(message, '失敗', 'error');
            }
            throw xhr;
        });
    };

    $(init);

    function init() {
        if (window.lucide) {
            lucide.createIcons();
        }
        bindUi();
        initViewer();
        loadAll();
    }

    function initViewer() {
        if (boot.cesiumIonToken) {
            Cesium.Ion.defaultAccessToken = boot.cesiumIonToken;
        }

        const baseLayer = Cesium.ImageryLayer.fromProviderAsync(
            Cesium.ArcGisMapServerImageryProvider.fromUrl(
                'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
            )
        );

        state.viewer = new Cesium.Viewer('cesiumContainer', {
            baseLayer: baseLayer,
            terrainProvider: new Cesium.EllipsoidTerrainProvider(),
            baseLayerPicker: false,
            animation: false,
            timeline: false,
            geocoder: false,
            homeButton: false,
            sceneModePicker: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            selectionIndicator: false,
            infoBox: false,
            shouldAnimate: true
        });
        state.viewer.scene.globe.depthTestAgainstTerrain = false;
        state.viewer.scene.globe.enableLighting = false;

        state.viewer.scene.globe.tileLoadProgressEvent.addEventListener(function (count) {
            state.tileReady = count === 0;
            $('#readyLabel').text(state.tileReady ? 'Cesium ready' : 'Tiles ' + count);
        });

        const handler = new Cesium.ScreenSpaceEventHandler(state.viewer.scene.canvas);
        handler.setInputAction(onMapClick, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler.setInputAction(onMouseMove, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    }

    function bindUi() {
        $('.tool-button[data-mode]').on('click', function () {
            setMode($(this).data('mode'));
        });
        $('#btnPresentationMode').on('click', togglePresentationMode);
        $('#btnLoadNtBuildings').on('click', loadNewTaipeiBuildings);
        $('#btnZoomHome').on('click', zoomHome);
        $('#versionSelect').on('change', function () {
            const versionId = Number($(this).val());
            state.version = findById(state.versions, 'version_id', versionId);
            updateExportLinks();
            $.when(loadTrees(), loadSceneItems());
        });
        $('#layerSelect').on('change', syncSelectedTreeDefaults);
        $('#assetSelect').on('change', syncSelectedTreeDefaults);
        $('#btnSaveTree').on('click', saveSelectedTree);
        $('#btnDeleteTree').on('click', deleteSelectedTree);
        $('#sceneTypeSelect').on('change', function () {
            clearSceneSelection();
            syncSceneTypeDefaults();
        });
        $('#sceneGeometryType').on('change', function () {
            clearSceneDraft();
        });
        $('#sceneAssetSelect').on('change', syncSceneAssetDefaults);
        $('#btnSaveSceneItem').on('click', saveSceneItem);
        $('#btnDeleteSceneItem').on('click', deleteSceneItem);
        $('#btnClearSceneDraft').on('click', clearSceneDraft);
        $('#btnLoadBuildings').on('click', loadNewTaipeiBuildings);
        $('#btnClearBuildings').on('click', clearExternalBuildings);
        $('#buildingStyleSelect').on('change', refreshExternalBuildingStyle);
        $('#btnPreviewScatter').on('click', previewScatter);
        $('#btnCommitScatter').on('click', commitScatter);
        $('#btnClearScatter').on('click', clearScatterDraft);
        $('#btnUploadCsv').on('click', uploadCsv);
    }

    function loadAll() {
        window.myAjax_async_json(apiBase + '/projects.php', { action: 'list' }, { method: 'GET' })
            .then(function (resp) {
                state.projects = resp.projects || [];
                state.versions = resp.versions || [];
                state.layers = resp.layers || [];
                state.project = resp.context.project;
                state.version = resp.context.version;
                $('#projectName').text(state.project.name);
                fillVersionSelect();
                fillLayerSelect();
                zoomHome();
                return window.myAjax_async_json(apiBase + '/assets.php', { action: 'list', project_id: state.project.project_id }, { method: 'GET' });
            })
            .then(function (resp) {
                state.assets = resp.items || [];
                fillAssetSelect();
                fillSceneLayerSelect();
                fillSceneAssetSelect();
                syncSceneTypeDefaults();
                updateExportLinks();
                return $.when(loadTrees(), loadSceneItems());
            })
            .catch(function () {
                $('#projectName').text('尚未初始化');
            });
    }

    function loadTrees() {
        if (!state.project || !state.version) {
            return $.Deferred().resolve().promise();
        }
        return window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'list',
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            limit: 50000
        }, { method: 'GET' }).then(function (resp) {
            state.trees = resp.items || [];
            renderTrees();
            updateCountBadge();
            return resp;
        });
    }

    function loadSceneItems() {
        if (!state.project || !state.version) {
            return $.Deferred().resolve().promise();
        }
        return window.myAjax_async_json(apiBase + '/scene_items.php', {
            action: 'list',
            project_id: state.project.project_id,
            version_id: state.version.version_id
        }, { method: 'GET' }).then(function (resp) {
            state.sceneItems = resp.items || [];
            renderSceneItems();
            updateCountBadge();
            return resp;
        });
    }

    function fillVersionSelect() {
        const $select = $('#versionSelect').empty();
        state.versions
            .filter(v => Number(v.project_id) === Number(state.project.project_id))
            .forEach(function (version) {
                $('<option>')
                    .val(version.version_id)
                    .text(version.name)
                    .prop('selected', Number(version.version_id) === Number(state.version.version_id))
                    .appendTo($select);
            });
    }

    function fillLayerSelect() {
        const $select = $('#layerSelect').empty();
        state.layers
            .filter(l => Number(l.project_id) === Number(state.project.project_id) && l.layer_type !== 'annotations')
            .forEach(function (layer) {
                $('<option>')
                    .val(layer.layer_id)
                    .text(layer.name)
                    .appendTo($select);
            });
    }

    function fillAssetSelect() {
        const $select = $('#assetSelect').empty();
        state.assets
            .filter(a => a.kind === 'tree' && Number(a.is_active) === 1)
            .forEach(function (asset) {
                $('<option>')
                    .val(asset.asset_id)
                    .text(asset.name)
                    .appendTo($select);
            });
    }

    function fillSceneLayerSelect() {
        const itemType = $('#sceneTypeSelect').val() || 'building';
        const $select = $('#sceneLayerSelect').empty();
        const layers = state.layers.filter(l => Number(l.project_id) === Number(state.project.project_id) && l.layer_type === itemType);
        const fallback = layers.length > 0 ? layers : state.layers.filter(l => Number(l.project_id) === Number(state.project.project_id) && l.layer_type !== 'annotations');
        fallback.forEach(function (layer) {
            $('<option>').val(layer.layer_id).text(layer.name).appendTo($select);
        });
    }

    function fillSceneAssetSelect() {
        const itemType = $('#sceneTypeSelect').val() || 'building';
        const $select = $('#sceneAssetSelect').empty();
        state.assets
            .filter(a => a.kind === itemType && Number(a.is_active) === 1)
            .forEach(function (asset) {
                $('<option>').val(asset.asset_id).text(asset.name).appendTo($select);
            });
    }

    function renderTrees() {
        state.treeEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.treeEntities.clear();
        state.trees.forEach(renderTree);
    }

    function renderSceneItems() {
        state.sceneEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.sceneEntities.clear();
        state.sceneItems.forEach(renderSceneItem);
    }

    function renderTree(tree) {
        const asset = findById(state.assets, 'asset_id', Number(tree.asset_id)) || {};
        const metadata = parseJson(tree.asset_metadata_json || asset.metadata_json, {});
        const color = Cesium.Color.fromCssColorString(metadata.color || '#2fbf71');
        const height = Number(tree.height_m || 0);
        const position = Cesium.Cartesian3.fromDegrees(Number(tree.lon), Number(tree.lat), height);
        const entityOptions = {
            id: 'tree-' + tree.tree_id,
            position: position,
            properties: {
                treeId: Number(tree.tree_id)
            }
        };

        if (asset.source_ref && asset.source_type !== 'none') {
            entityOptions.model = {
                uri: modelUri(asset),
                scale: Number(tree.scale || asset.default_scale || 1),
                minimumPixelSize: 32,
                maximumScale: 80
            };
            entityOptions.orientation = Cesium.Transforms.headingPitchRollQuaternion(
                position,
                new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(Number(tree.rotation_deg || 0)), 0, 0)
            );
        } else {
            entityOptions.point = {
                pixelSize: clamp(10 * Number(tree.scale || 1), 7, 20),
                color: color.withAlpha(0.95),
                outlineColor: Cesium.Color.WHITE.withAlpha(0.75),
                outlineWidth: 1,
                heightReference: Cesium.HeightReference.NONE,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            };
            entityOptions.label = {
                text: tree.name || '',
                font: '12px "Microsoft JhengHei", sans-serif',
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK.withAlpha(0.7),
                outlineWidth: 2,
                pixelOffset: new Cesium.Cartesian2(0, -18),
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 900)
            };
        }

        const entity = state.viewer.entities.add(entityOptions);
        state.treeEntities.set(Number(tree.tree_id), entity);
    }

    function renderSceneItem(item) {
        const geometry = parseJson(item.geometry_json, null);
        if (!geometry) {
            return;
        }
        const color = Cesium.Color.fromCssColorString(item.color || sceneTypeMeta[item.item_type]?.color || '#e3b44b')
            .withAlpha(clamp(Number(item.opacity || 0.75), 0.05, 1));
        const outline = Cesium.Color.WHITE.withAlpha(0.65);
        const entityOptions = {
            id: 'scene-' + item.item_id,
            properties: {
                itemId: Number(item.item_id)
            }
        };

        if (item.geometry_type === 'POINT') {
            const position = Cesium.Cartesian3.fromDegrees(Number(item.lon), Number(item.lat), Number(item.height_m || 0));
            entityOptions.position = position;
            if (item.item_type === 'building') {
                const h = Math.max(1, Number(item.height_m || 12));
                entityOptions.position = Cesium.Cartesian3.fromDegrees(Number(item.lon), Number(item.lat), h / 2);
                entityOptions.box = {
                    dimensions: new Cesium.Cartesian3(
                        Math.max(1, Number(item.width_m || 20)),
                        Math.max(1, Number(item.length_m || 20)),
                        h
                    ),
                    material: color,
                    outline: true,
                    outlineColor: outline
                };
                entityOptions.orientation = Cesium.Transforms.headingPitchRollQuaternion(
                    entityOptions.position,
                    new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(Number(item.rotation_deg || 0)), 0, 0)
                );
            } else if (item.item_type === 'water' || item.item_type === 'ground') {
                entityOptions.ellipse = {
                    semiMajorAxis: Math.max(1, Number(item.length_m || 30)) / 2,
                    semiMinorAxis: Math.max(1, Number(item.width_m || 30)) / 2,
                    material: color,
                    outline: true,
                    outlineColor: outline,
                    height: Number(item.height_m || 0)
                };
            } else {
                entityOptions.point = {
                    pixelSize: clamp(Number(item.width_m || 8), 6, 26),
                    color: color,
                    outlineColor: outline,
                    outlineWidth: 1,
                    disableDepthTestDistance: Number.POSITIVE_INFINITY
                };
            }
        } else if (item.geometry_type === 'LINESTRING') {
            const positions = geometry.coordinates.map(p => Cesium.Cartesian3.fromDegrees(Number(p[0]), Number(p[1]), Number(item.height_m || 0)));
            entityOptions.corridor = {
                positions: positions,
                width: Math.max(1, Number(item.width_m || 6)),
                material: color,
                outline: true,
                outlineColor: outline,
                height: Number(item.height_m || 0)
            };
        } else if (item.geometry_type === 'POLYGON') {
            const ring = geometry.coordinates && geometry.coordinates[0] ? geometry.coordinates[0] : [];
            const positions = ring.map(p => Cesium.Cartesian3.fromDegrees(Number(p[0]), Number(p[1]), Number(item.height_m || 0)));
            entityOptions.polygon = {
                hierarchy: positions,
                material: color,
                outline: true,
                outlineColor: outline,
                height: Number(item.height_m || 0)
            };
        }

        entityOptions.label = {
            text: item.name || sceneTypeMeta[item.item_type]?.label || '場景元件',
            font: '12px "Microsoft JhengHei", sans-serif',
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK.withAlpha(0.75),
            outlineWidth: 2,
            pixelOffset: new Cesium.Cartesian2(0, -18),
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1600)
        };

        const entity = state.viewer.entities.add(entityOptions);
        state.sceneEntities.set(Number(item.item_id), entity);
    }

    function loadNewTaipeiBuildings() {
        if (!state.viewer) {
            return $.Deferred().resolve().promise();
        }
        const center = currentViewCenter();
        const maxLimit = Number(buildingSourceMeta.max_limit || 1200);
        const limit = clamp(Number($('#buildingLimit').val() || buildingSourceMeta.default_limit || 350), 1, maxLimit);
        const wmsId = Number($('#buildingWmsId').val() || buildingSourceMeta.wms_id || 8418);
        const url = String(buildingSourceMeta.identity_url || 'https://3wa.tw/easymap_server/identity.php')
            + '?' + $.param({
                mode: 'identity',
                wms_id: wmsId,
                lon: round(center.lon, 8),
                lat: round(center.lat, 8),
                limit: limit
            });
        $('#buildingMeta').text('讀取新北建物中...');
        return window.myAjax_async_json(url, '', { method: 'GET', timeout: 65000, crossDomain: true, silent: true })
            .catch(function () {
                $('#buildingMeta').text('CORS 直連失敗，改用本機 proxy...');
                return window.myAjax_async_json(apiBase + '/buildings.php', {
                    action: 'query',
                    source: 'new_taipei_113',
                    wms_id: wmsId,
                    lon: round(center.lon, 8),
                    lat: round(center.lat, 8),
                    limit: limit
                }, { method: 'GET', timeout: 65000 });
            }).then(function (resp) {
            if (!resp || resp.STATUS !== 'OK') {
                const message = resp && resp.msg ? resp.msg : '建物服務回應失敗';
                $('#buildingMeta').text(message);
                throw new Error(message);
            }
            state.externalBuildings = normalizeExternalBuildings(resp.DATA || []);
            renderExternalBuildings();
            updateCountBadge();
            const title = resp.WMS_INFO && resp.WMS_INFO.title ? resp.WMS_INFO.title : buildingSourceMeta.name;
            $('#buildingMeta').text(title + '：' + state.externalBuildings.length + ' 棟 / ' + buildingStyleLabel() + ' / ' + round(center.lon, 5) + ', ' + round(center.lat, 5));
            window.dialogMyBoxOn('已套用 ' + state.externalBuildings.length + ' 棟新北建物。', '新北建物', 'success');
            return resp;
        });
    }

    function normalizeExternalBuildings(rows) {
        return (rows || []).filter(row => row && row.ORZ_WKT).map(function (row) {
            return {
                ogc_fid: row.ogc_fid || null,
                build_id: row.build_id || row.id || null,
                name: row.buildname || row['建物編號'] || '',
                lon: Number(row.ORZ_LON || 0),
                lat: Number(row.ORZ_LAT || 0),
                distance_m: Number(row.ORZ_DISTANCE || 0),
                height_m: externalBuildingHeight(row),
                floors: Number(row.build_no || row.b1d || row['建物樓層數'] || 0),
                lod: row.model_lod || null,
                wkt: row.ORZ_WKT
            };
        });
    }

    function externalBuildingHeight(row) {
        if (Number(row.build_h) > 0) {
            return round(Number(row.build_h), 2);
        }
        if (Number(row.b1d) > 0) {
            return round(Number(row.b1d) * 3.5, 2);
        }
        if (Number(row['建物樓層數']) > 0) {
            return round(Number(row['建物樓層數']) * 3.5, 2);
        }
        return 3.5;
    }

    function renderExternalBuildings() {
        clearExternalBuildingEntities();
        let rendered = 0;
        state.externalBuildings.forEach(function (building, index) {
            const hierarchies = parseWktPolygonHierarchies(building.wkt);
            const height = Math.max(1, Number(building.height_m || 3.5));
            hierarchies.forEach(function (hierarchy) {
                const id = String(building.ogc_fid || building.build_id || rendered);
                const entity = state.viewer.entities.add({
                    polygon: {
                        hierarchy: hierarchy,
                        height: 0,
                        extrudedHeight: height,
                        material: buildingMaterial(building, height, index),
                        outline: false,
                        closeTop: true,
                        closeBottom: true
                    },
                    properties: {
                        externalBuildingId: id,
                        buildingHeight: height
                    }
                });
                state.externalBuildingEntities.push(entity);
                rendered++;
            });
        });
        state.externalBuildingRenderedCount = rendered;
        $('#buildingMeta').text('已渲染 ' + rendered + ' 個建物面 / ' + buildingStyleLabel());
    }

    function clearExternalBuildings() {
        state.externalBuildings = [];
        clearExternalBuildingEntities();
        updateCountBadge();
        $('#buildingMeta').text('尚未載入');
    }

    function clearExternalBuildingEntities() {
        state.externalBuildingEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.externalBuildingEntities = [];
        state.externalBuildingRenderedCount = 0;
    }

    function refreshExternalBuildingStyle() {
        if (!state.externalBuildings.length) {
            $('#buildingMeta').text('尚未載入');
            return;
        }
        renderExternalBuildings();
        $('#buildingMeta').text('已切換貼皮：' + buildingStyleLabel() + ' / ' + state.externalBuildingRenderedCount + ' 個建物面');
    }

    function buildingMaterial(building, height, index) {
        const style = $('#buildingStyleSelect').val() || 'height';
        if (style === 'mixed') {
            const bucket = stableBucket(String(building.ogc_fid || building.build_id || index), 4);
            return [buildingResidentialMaterial, buildingGlassMaterial, buildingConcreteMaterial, buildingHeightColor][bucket](height);
        }
        if (style === 'white') {
            return Cesium.Color.fromCssColorString('#f4f1e8').withAlpha(0.72);
        }
        if (style === 'residential') {
            return buildingResidentialMaterial(height);
        }
        if (style === 'glass') {
            return buildingGlassMaterial(height);
        }
        if (style === 'concrete') {
            return buildingConcreteMaterial(height);
        }
        return buildingHeightColor(height);
    }

    function buildingResidentialMaterial(height) {
        const alpha = height > 18 ? 0.78 : 0.72;
        if (Cesium.CheckerboardMaterialProperty) {
            return new Cesium.CheckerboardMaterialProperty({
                evenColor: Cesium.Color.fromCssColorString('#eadfca').withAlpha(alpha),
                oddColor: Cesium.Color.fromCssColorString('#b78362').withAlpha(alpha * 0.82),
                repeat: new Cesium.Cartesian2(5, 9)
            });
        }
        return Cesium.Color.fromCssColorString('#eadfca').withAlpha(alpha);
    }

    function buildingGlassMaterial(height) {
        const alpha = height > 28 ? 0.72 : 0.62;
        if (Cesium.StripeMaterialProperty && Cesium.StripeOrientation) {
            return new Cesium.StripeMaterialProperty({
                evenColor: Cesium.Color.fromCssColorString('#9cc7da').withAlpha(alpha),
                oddColor: Cesium.Color.fromCssColorString('#24465a').withAlpha(alpha),
                repeat: 18,
                orientation: Cesium.StripeOrientation.VERTICAL
            });
        }
        return Cesium.Color.fromCssColorString('#4f8ba6').withAlpha(alpha);
    }

    function buildingConcreteMaterial(height) {
        const alpha = height > 20 ? 0.78 : 0.68;
        if (Cesium.GridMaterialProperty) {
            return new Cesium.GridMaterialProperty({
                color: Cesium.Color.fromCssColorString('#c5c0b5').withAlpha(alpha),
                cellAlpha: 0.18,
                lineCount: new Cesium.Cartesian2(7, 10),
                lineThickness: new Cesium.Cartesian2(1.0, 1.0),
                lineOffset: new Cesium.Cartesian2(0.0, 0.0)
            });
        }
        return Cesium.Color.fromCssColorString('#b9b5aa').withAlpha(alpha);
    }

    function buildingStyleLabel() {
        const $option = $('#buildingStyleSelect option:selected');
        return $option.length ? $option.text() : '依高度分色';
    }

    function stableBucket(seed, size) {
        let hash = 0;
        for (let i = 0; i < seed.length; i++) {
            hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
        }
        return Math.abs(hash) % Math.max(1, size);
    }

    function buildingHeightColor(height) {
        if (height >= 60) {
            return Cesium.Color.fromCssColorString('#dc3b32').withAlpha(0.78);
        }
        if (height >= 28) {
            return Cesium.Color.fromCssColorString('#e89f3d').withAlpha(0.76);
        }
        if (height >= 12) {
            return Cesium.Color.fromCssColorString('#e9d8aa').withAlpha(0.74);
        }
        return Cesium.Color.fromCssColorString('#f4f1e8').withAlpha(0.7);
    }

    function modelUri(asset) {
        if (asset.source_type === 'ion') {
            return Cesium.IonResource.fromAssetId(Number(asset.source_ref));
        }
        return asset.source_ref;
    }

    function togglePresentationMode() {
        if (state.presentationActive) {
            stopPresentationMode();
        } else {
            startPresentationMode();
        }
    }

    function startPresentationMode() {
        state.presentationActive = true;
        state.savedCamera = {
            position: Cesium.Cartesian3.clone(state.viewer.camera.position),
            direction: Cesium.Cartesian3.clone(state.viewer.camera.direction),
            up: Cesium.Cartesian3.clone(state.viewer.camera.up),
            right: Cesium.Cartesian3.clone(state.viewer.camera.right)
        };
        document.body.classList.add('presentation-active');
        setMode('select');
        state.viewer.clock.shouldAnimate = true;
        state.viewer.clock.multiplier = 1;
        hideEditorEntitiesForPresentation();
        clearPresentationLayer();
        buildPresentationLayer();
        startPresentationAnimationLoop();
        flyPresentationCamera();
        $('#modeLabel').text('展示模式');
        $('#saveLabel').text('Cinematic');
        window.dialogMyBoxOn('展示模式已啟用', 'Rapid Viz', 'success');
    }

    function stopPresentationMode() {
        state.presentationActive = false;
        document.body.classList.remove('presentation-active');
        clearPresentationLayer();
        restoreEditorEntitiesForPresentation();
        if (state.savedCamera) {
            state.viewer.camera.flyTo({
                destination: state.savedCamera.position,
                orientation: {
                    direction: state.savedCamera.direction,
                    up: state.savedCamera.up
                },
                duration: 0.8
            });
        }
        $('#modeLabel').text('選取');
        $('#saveLabel').text('Ready');
    }

    function buildPresentationLayer() {
        const project = state.project || boot.defaultProject;
        const centerLon = Number(project.center_lon || project.centerLon || boot.defaultProject.center_lon);
        const centerLat = Number(project.center_lat || project.centerLat || boot.defaultProject.center_lat);
        addDemoCloudDeck(centerLon, centerLat);
        addDemoSkyline(centerLon, centerLat);
        addDemoWaterAndGreen(centerLon, centerLat);
        addDemoRoadSystem(centerLon, centerLat);
        addDanjiangBridgeStructure(centerLon, centerLat);
        addDemoRoadsideTrees(centerLon, centerLat);
        addDemoTraffic(centerLon, centerLat);
        addDemoPedestrians(centerLon, centerLat);
        addDemoRiverTraffic(centerLon, centerLat);
        addDemoSign(centerLon, centerLat);
    }

    function clearPresentationLayer() {
        state.trafficCallbacks.forEach(cb => state.viewer.clock.onTick.removeEventListener(cb));
        state.trafficCallbacks = [];
        stopPresentationAnimationLoop();
        state.presentationEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.presentationEntities = [];
    }

    function startPresentationAnimationLoop() {
        if (state.presentationAnimationFrameId !== null) {
            window.clearInterval(state.presentationAnimationFrameId);
            state.presentationAnimationFrameId = null;
        }
        state.presentationStartMs = performance.now();
        state.presentationLastFrameMs = state.presentationStartMs;
        const animate = function () {
            if (!state.presentationActive) {
                return;
            }
            const now = performance.now();
            const seconds = (now - state.presentationStartMs) / 1000;
            const deltaSeconds = Math.min(0.08, Math.max(0, (now - state.presentationLastFrameMs) / 1000));
            state.presentationLastFrameMs = now;
            state.presentationAnimators.forEach(function (animator) {
                animator(seconds, deltaSeconds);
            });
        };
        animate();
        state.presentationAnimationFrameId = window.setInterval(animate, 50);
    }

    function stopPresentationAnimationLoop() {
        if (state.presentationAnimationFrameId !== null) {
            window.clearInterval(state.presentationAnimationFrameId);
            state.presentationAnimationFrameId = null;
        }
        state.presentationAnimators = [];
    }

    function addPresentationAnimator(animator) {
        state.presentationAnimators.push(animator);
    }

    function hideEditorEntitiesForPresentation() {
        restoreEditorEntitiesForPresentation();
        const entities = [];
        state.treeEntities.forEach(entity => entities.push(entity));
        state.sceneEntities.forEach(entity => entities.push(entity));
        state.externalBuildingEntities.forEach(entity => entities.push(entity));
        state.presentationHiddenEntities = entities.map(function (entity) {
            const previousShow = entity.show !== false;
            entity.show = false;
            return { entity: entity, show: previousShow };
        });
    }

    function restoreEditorEntitiesForPresentation() {
        state.presentationHiddenEntities.forEach(function (item) {
            item.entity.show = item.show;
        });
        state.presentationHiddenEntities = [];
    }

    function flyPresentationCamera() {
        const project = state.project || boot.defaultProject;
        const centerLon = Number(project.center_lon || project.centerLon || boot.defaultProject.center_lon);
        const centerLat = Number(project.center_lat || project.centerLat || boot.defaultProject.center_lat);
        state.viewer.scene.skyAtmosphere.show = true;
        state.viewer.scene.fog.enabled = true;
        state.viewer.camera.flyTo({
            destination: offsetPosition(centerLon, centerLat, 0, -1240, 165),
            orientation: {
                heading: Cesium.Math.toRadians(0),
                pitch: Cesium.Math.toRadians(-7.8),
                roll: 0
            },
            duration: 1.2
        });
    }

    function addDemoRoadSystem(centerLon, centerLat) {
        const roadColor = Cesium.Color.fromCssColorString('#6f7880').withAlpha(0.98);
        const asphaltColor = Cesium.Color.fromCssColorString('#59636b').withAlpha(0.96);
        const laneColor = Cesium.Color.WHITE.withAlpha(0.96);
        const shoulderColor = Cesium.Color.fromCssColorString('#71806f').withAlpha(0.74);
        const centerline = [
            [-26, -1180], [-14, -520], [2, 120], [18, 780], [34, 1480]
        ];

        addPresentationEntity({
            corridor: {
                positions: centerline.map(p => offsetPosition(centerLon, centerLat, p[0], p[1], 12)),
                width: 206,
                cornerType: Cesium.CornerType.ROUNDED,
                height: 12,
                material: asphaltColor
            }
        });

        [-116, 116].forEach(function (offset) {
            addPresentationEntity({
                corridor: {
                    positions: centerline.map(p => offsetPosition(centerLon, centerLat, p[0] + offset, p[1], 11)),
                    width: 22,
                    height: 11,
                    material: shoulderColor
                }
            });
        });

        [-76, -52, -28, -4, 28, 52, 76].forEach(function (offset) {
            addPresentationEntity({
                polyline: {
                    positions: centerline.map(p => offsetPosition(centerLon, centerLat, p[0] + offset, p[1], 18)),
                    width: offset === -4 ? 7 : 5,
                    material: laneColor,
                    depthFailMaterial: laneColor
                }
            });
        });

        [-102, 102].forEach(function (offset) {
            addPresentationEntity({
                polyline: {
                    positions: centerline.map(p => offsetPosition(centerLon, centerLat, p[0] + offset, p[1], 23)),
                    width: 7,
                    material: roadColor,
                    depthFailMaterial: roadColor
                }
            });
        });

        [-14, 14].forEach(function (offset) {
            addPresentationEntity({
                corridor: {
                    positions: centerline.map(p => offsetPosition(centerLon, centerLat, p[0] + offset, p[1], 13)),
                    width: 9,
                    height: 13,
                    material: Cesium.Color.fromCssColorString('#4d7444').withAlpha(0.86)
                }
            });
        });
    }

    function addDanjiangBridgeStructure(centerLon, centerLat) {
        const steel = Cesium.Color.fromCssColorString('#dbe5ea').withAlpha(0.96);
        const steelDark = Cesium.Color.fromCssColorString('#6d7a82').withAlpha(0.98);
        const cable = Cesium.Color.fromCssColorString('#f8fafc').withAlpha(0.86);
        const glassRail = Cesium.Color.fromCssColorString('#c7f3ff').withAlpha(0.36);
        const deckLine = [
            [-26, -1180], [-14, -520], [2, 120], [18, 780], [34, 1480]
        ];

        addPresentationEntity({
            corridor: {
                positions: deckLine.map(p => offsetPosition(centerLon, centerLat, p[0], p[1], 8)),
                width: 238,
                cornerType: Cesium.CornerType.ROUNDED,
                height: 8,
                material: Cesium.Color.fromCssColorString('#7b868d').withAlpha(0.5)
            }
        });

        [-122, 122].forEach(function (edge) {
            addPresentationEntity({
                polyline: {
                    positions: deckLine.map(p => offsetPosition(centerLon, centerLat, p[0] + edge, p[1], 30)),
                    width: 6,
                    material: glassRail,
                    depthFailMaterial: glassRail
                }
            });
            addPresentationEntity({
                polyline: {
                    positions: deckLine.map(p => offsetPosition(centerLon, centerLat, p[0] + edge, p[1], 40)),
                    width: 4,
                    material: steel,
                    depthFailMaterial: steel
                }
            });
        });

        [-96, 96].forEach(function (walkway) {
            addPresentationEntity({
                corridor: {
                    positions: deckLine.map(p => offsetPosition(centerLon, centerLat, p[0] + walkway, p[1], 17)),
                    width: 16,
                    height: 17,
                    material: Cesium.Color.fromCssColorString('#b9c6cb').withAlpha(0.72)
                }
            });
        });

        [-360, 330].forEach(function (towerNorth, towerIdx) {
            const towerEast = towerIdx === 0 ? -46 : 46;
            addBridgeTower(centerLon, centerLat, towerEast, towerNorth, steel, steelDark, cable);
        });

        [-860, -610, -160, 90, 560, 820, 1120].forEach(function (north) {
            addPresentationEntity({
                polyline: {
                    positions: [
                        offsetPosition(centerLon, centerLat, -132 + north * 0.018, north, 14),
                        offsetPosition(centerLon, centerLat, 132 + north * 0.018, north, 14)
                    ],
                    width: 3,
                    material: steelDark.withAlpha(0.58),
                    depthFailMaterial: steelDark.withAlpha(0.58)
                }
            });
        });
    }

    function addBridgeTower(centerLon, centerLat, towerEast, towerNorth, steel, steelDark, cable) {
        const topHeight = 225;
        [-28, 28].forEach(function (legOffset) {
            const legPosition = offsetPosition(centerLon, centerLat, towerEast + legOffset, towerNorth, 112);
            addPresentationEntity({
                position: legPosition,
                box: {
                    dimensions: new Cesium.Cartesian3(15, 26, 205),
                    material: steel,
                    outline: true,
                    outlineColor: Cesium.Color.WHITE.withAlpha(0.22)
                }
            });
        });

        [
            { height: 92, width: 84 },
            { height: 170, width: 104 },
            { height: 218, width: 74 }
        ].forEach(function (beam) {
            addPresentationEntity({
                position: offsetPosition(centerLon, centerLat, towerEast, towerNorth, beam.height),
                box: {
                    dimensions: new Cesium.Cartesian3(beam.width, 18, 12),
                    material: steelDark,
                    outline: true,
                    outlineColor: Cesium.Color.WHITE.withAlpha(0.16)
                }
            });
        });

        const anchorNorths = [towerNorth - 390, towerNorth - 260, towerNorth - 130, towerNorth + 130, towerNorth + 260, towerNorth + 390];
        [-112, -72, 72, 112].forEach(function (anchorEast) {
            anchorNorths.forEach(function (anchorNorth, idx) {
                const top = offsetPosition(centerLon, centerLat, towerEast + (anchorEast < 0 ? -28 : 28), towerNorth, topHeight - idx * 4);
                const deck = offsetPosition(centerLon, centerLat, anchorEast + anchorNorth * 0.018, anchorNorth, 31);
                addPresentationEntity({
                    polyline: {
                        positions: [top, deck],
                        width: idx % 2 === 0 ? 3 : 2,
                        material: cable,
                        depthFailMaterial: cable.withAlpha(0.58)
                    }
                });
            });
        });
    }

    function addDemoRoadsideTrees(centerLon, centerLat) {
        const northMarks = [-1080, -760, -450, -130, 200, 530, 880, 1230];
        [-154, 154].forEach(function (sideOffset, sideIdx) {
            northMarks.forEach(function (north, idx) {
                const asset = presentationModelAssets.trees[(idx + sideIdx) % presentationModelAssets.trees.length];
                const jitter = ((idx % 3) - 1) * 12;
                const east = sideOffset + jitter + north * 0.012;
                const scale = asset.scale + ((idx + sideIdx) % 4) * 0.22;
                const position = offsetPosition(centerLon, centerLat, east, north, 15);
                addPresentationEntity({
                    name: asset.name + ' 展示樹',
                    position: position,
                    orientation: Cesium.Transforms.headingPitchRollQuaternion(
                        position,
                        new Cesium.HeadingPitchRoll(Cesium.Math.toRadians((idx * 37 + sideIdx * 91) % 360), 0, 0)
                    ),
                    model: {
                        uri: modelAssetUri(asset.id),
                        scale: scale,
                        minimumPixelSize: asset.minimumPixelSize,
                        maximumScale: 70,
                        runAnimations: true,
                        shadows: Cesium.ShadowMode.DISABLED,
                        color: Cesium.Color.fromCssColorString(sideIdx % 2 ? '#5ca457' : '#74b86d').withAlpha(0.96),
                        colorBlendMode: Cesium.ColorBlendMode.MIX,
                        colorBlendAmount: 0.28,
                        heightReference: Cesium.HeightReference.NONE
                    }
                });
            });
        });
    }

    function addDemoTraffic(centerLon, centerLat) {
        const lanes = [-82, -58, -34, 34, 58, 82];
        for (let i = 0; i < 18; i++) {
            const asset = presentationModelAssets.vehicles[i % presentationModelAssets.vehicles.length];
            const laneOffset = lanes[i % lanes.length];
            const direction = laneOffset < 0 ? 1 : -1;
            const speed = 58 + (i % 6) * 9 + asset.speedBonus * 1.4;
            const start = -1120 + i * 96;
            const initialNorth = wrapRange(start, -1120, 1450);
            const position = trafficPosition(centerLon, centerLat, laneOffset, initialNorth, asset.lift);
            const color = Cesium.Color.fromCssColorString(asset.color).withAlpha(0.82);
            const trail = addPresentationEntity({
                polyline: {
                    positions: trafficTrailPositions(centerLon, centerLat, laneOffset, initialNorth, direction, asset.lift),
                    width: 9,
                    material: new Cesium.PolylineGlowMaterialProperty({
                        glowPower: 0.34,
                        taperPower: 0.86,
                        color: color.withAlpha(0.86)
                    }),
                    depthFailMaterial: color.withAlpha(0.66)
                }
            });
            const entity = addPresentationEntity({
                name: asset.name + ' 展示車流',
                position: position,
                orientation: Cesium.Transforms.headingPitchRollQuaternion(
                    position,
                    new Cesium.HeadingPitchRoll(trafficHeading(direction, asset), 0, 0)
                ),
                model: {
                    uri: modelAssetUri(asset.id),
                    scale: asset.scale,
                    minimumPixelSize: asset.minimumPixelSize,
                    maximumScale: 90,
                    runAnimations: true,
                    shadows: Cesium.ShadowMode.DISABLED,
                    color: color.withAlpha(0.96),
                    colorBlendMode: Cesium.ColorBlendMode.MIX,
                    colorBlendAmount: 0.32,
                    silhouetteColor: color.withAlpha(0.35),
                    silhouetteSize: 0.7,
                    heightReference: Cesium.HeightReference.NONE
                }
            });
            const cb = function (seconds) {
                const north = wrapRange(start + seconds * speed * direction, -1120, 1450);
                const animatedLane = laneOffset + Math.sin(seconds * 1.3 + i) * 2.6;
                const current = trafficPosition(centerLon, centerLat, animatedLane, north, asset.lift);
                const lean = Math.sin(seconds * 5.8 + i) * 0.07 * direction;
                setEntityPosition(entity, current);
                setEntityOrientation(entity, Cesium.Transforms.headingPitchRollQuaternion(
                    current,
                    new Cesium.HeadingPitchRoll(trafficHeading(direction, asset), 0, lean)
                ));
                setPolylinePositions(trail, trafficTrailPositions(centerLon, centerLat, animatedLane, north, direction, asset.lift));
            };
            addPresentationAnimator(cb);
        }
    }

    function trafficPosition(centerLon, centerLat, laneOffset, north, lift) {
        return offsetPosition(centerLon, centerLat, laneOffset + north * 0.018, north, lift || 10);
    }

    function trafficTrailPositions(centerLon, centerLat, laneOffset, north, direction, lift) {
        const trailLength = 126;
        return [
            trafficPosition(centerLon, centerLat, laneOffset, north - direction * trailLength, (lift || 10) + 0.15),
            trafficPosition(centerLon, centerLat, laneOffset, north, (lift || 10) + 0.15)
        ];
    }

    function trafficHeading(direction, asset) {
        return (direction > 0 ? 0 : Math.PI) + Cesium.Math.toRadians(Number(asset.headingOffsetDeg || 0));
    }

    function addDemoPedestrians(centerLon, centerLat) {
        const asset = presentationModelAssets.people[0];
        const walkwayOffsets = [-108, 108];
        for (let i = 0; i < 8; i++) {
            const walkwayOffset = walkwayOffsets[i % walkwayOffsets.length];
            const direction = walkwayOffset < 0 ? 1 : -1;
            const speed = 5.8 + (i % 5) * 1.05;
            const start = -1080 + i * 176;
            const initialNorth = wrapRange(start, -1120, 1450);
            const initial = pedestrianPosition(centerLon, centerLat, walkwayOffset, initialNorth, asset.lift);
            const color = Cesium.Color.fromCssColorString(i % 2 ? '#60a5fa' : asset.color).withAlpha(0.95);
            const entity = addPresentationEntity({
                name: asset.name + ' #' + (i + 1),
                position: initial,
                orientation: Cesium.Transforms.headingPitchRollQuaternion(
                    initial,
                    new Cesium.HeadingPitchRoll(trafficHeading(direction, asset), 0, 0)
                ),
                model: {
                    uri: modelAssetUri(asset.id),
                    scale: asset.scale,
                    minimumPixelSize: asset.minimumPixelSize,
                    maximumScale: 46,
                    runAnimations: true,
                    shadows: Cesium.ShadowMode.DISABLED,
                    color: color,
                    colorBlendMode: Cesium.ColorBlendMode.MIX,
                    colorBlendAmount: 0.24,
                    silhouetteColor: Cesium.Color.WHITE.withAlpha(0.32),
                    silhouetteSize: 0.55,
                    heightReference: Cesium.HeightReference.NONE
                }
            });
            const cb = function (seconds) {
                const north = wrapRange(start + seconds * speed * direction, -1120, 1450);
                const animatedWalkway = walkwayOffset + Math.sin(seconds * 1.6 + i) * 1.4;
                const current = pedestrianPosition(centerLon, centerLat, animatedWalkway, north, asset.lift + Math.abs(Math.sin(seconds * 6.8 + i)) * 0.35);
                const sway = Math.sin(seconds * 7.6 + i) * 0.08;
                setEntityPosition(entity, current);
                setEntityOrientation(entity, Cesium.Transforms.headingPitchRollQuaternion(
                    current,
                    new Cesium.HeadingPitchRoll(trafficHeading(direction, asset), 0, sway)
                ));
            };
            addPresentationAnimator(cb);
        }
    }

    function pedestrianPosition(centerLon, centerLat, walkwayOffset, north, lift) {
        return offsetPosition(centerLon, centerLat, walkwayOffset + north * 0.018, north, lift || 24);
    }

    function addDemoRiverTraffic(centerLon, centerLat) {
        const boats = [
            { north: -650, start: -760, direction: 1, speed: 38, color: '#f8fafc', wake: '#dff7ff' },
            { north: -250, start: 720, direction: -1, speed: 34, color: '#f97316', wake: '#fde68a' },
            { north: 180, start: -920, direction: 1, speed: 29, color: '#38bdf8', wake: '#bae6fd' },
            { north: 610, start: 840, direction: -1, speed: 25, color: '#e5e7eb', wake: '#dbeafe' }
        ];
        boats.forEach(function (boat, idx) {
            const initialEast = wrapRange(boat.start, -980, 980);
            const position = boatPosition(centerLon, centerLat, initialEast, boat.north, 7);
            const boatColor = Cesium.Color.fromCssColorString(boat.color).withAlpha(0.96);
            const wakeColor = Cesium.Color.fromCssColorString(boat.wake).withAlpha(0.52);
            const wake = addPresentationEntity({
                polyline: {
                    positions: boatWakePositions(centerLon, centerLat, initialEast, boat.north, boat.direction),
                    width: 11,
                    material: new Cesium.PolylineGlowMaterialProperty({
                        glowPower: 0.24,
                        taperPower: 0.88,
                        color: wakeColor.withAlpha(0.72)
                    }),
                    depthFailMaterial: wakeColor.withAlpha(0.48)
                }
            });
            const hull = addPresentationEntity({
                name: '淡水河船流 #' + (idx + 1),
                position: position,
                orientation: Cesium.Transforms.headingPitchRollQuaternion(
                    position,
                    new Cesium.HeadingPitchRoll(boat.direction > 0 ? Cesium.Math.toRadians(90) : Cesium.Math.toRadians(-90), 0, 0)
                ),
                box: {
                    dimensions: new Cesium.Cartesian3(34, 10, 5),
                    material: boatColor,
                    outline: true,
                    outlineColor: Cesium.Color.WHITE.withAlpha(0.34)
                }
            });
            const cabinInitial = boatPosition(centerLon, centerLat, initialEast - boat.direction * 4, boat.north, 12);
            const cabin = addPresentationEntity({
                position: cabinInitial,
                orientation: Cesium.Transforms.headingPitchRollQuaternion(
                    cabinInitial,
                    new Cesium.HeadingPitchRoll(boat.direction > 0 ? Cesium.Math.toRadians(90) : Cesium.Math.toRadians(-90), 0, 0)
                ),
                box: {
                    dimensions: new Cesium.Cartesian3(13, 8, 7),
                    material: Cesium.Color.WHITE.withAlpha(0.92),
                    outline: true,
                    outlineColor: boatColor.withAlpha(0.42)
                }
            });
            const cb = function (seconds) {
                const east = wrapRange(boat.start + seconds * boat.speed * boat.direction, -980, 980);
                const animatedNorth = boat.north + Math.sin(seconds * 0.9 + idx) * 14;
                const current = boatPosition(centerLon, centerLat, east, animatedNorth, 7);
                const heading = boat.direction > 0 ? Cesium.Math.toRadians(90) : Cesium.Math.toRadians(-90);
                const roll = Math.sin(seconds * 2.2 + idx) * 0.05;
                setEntityPosition(hull, current);
                setEntityOrientation(hull, Cesium.Transforms.headingPitchRollQuaternion(
                    current,
                    new Cesium.HeadingPitchRoll(heading, 0, roll)
                ));
                const cabinPosition = boatPosition(centerLon, centerLat, east - boat.direction * 4, animatedNorth, 12);
                setEntityPosition(cabin, cabinPosition);
                setEntityOrientation(cabin, Cesium.Transforms.headingPitchRollQuaternion(
                    cabinPosition,
                    new Cesium.HeadingPitchRoll(heading, 0, roll)
                ));
                setPolylinePositions(wake, boatWakePositions(centerLon, centerLat, east, animatedNorth, boat.direction));
            };
            addPresentationAnimator(cb);
        });
    }

    function boatPosition(centerLon, centerLat, east, north, lift) {
        return offsetPosition(centerLon, centerLat, east, north, lift || 6);
    }

    function boatWakePositions(centerLon, centerLat, east, north, direction) {
        return [
            boatPosition(centerLon, centerLat, east - direction * 150, north - 16, 5.6),
            boatPosition(centerLon, centerLat, east - direction * 82, north - 7, 5.8),
            boatPosition(centerLon, centerLat, east, north, 6)
        ];
    }

    function setEntityPosition(entity, position) {
        if (entity.position && typeof entity.position.setValue === 'function') {
            entity.position.setValue(position);
            return;
        }
        entity.position = position;
    }

    function setEntityOrientation(entity, orientation) {
        if (entity.orientation && typeof entity.orientation.setValue === 'function') {
            entity.orientation.setValue(orientation);
            return;
        }
        entity.orientation = orientation;
    }

    function setPolylinePositions(entity, positions) {
        if (entity.polyline && entity.polyline.positions && typeof entity.polyline.positions.setValue === 'function') {
            entity.polyline.positions.setValue(positions);
            return;
        }
        entity.polyline.positions = positions;
    }

    function addDemoSign(centerLon, centerLat) {
        const gantryNorth = -315;
        addPresentationEntity({
            polyline: {
                positions: [
                    offsetPosition(centerLon, centerLat, -135, gantryNorth, 66),
                    offsetPosition(centerLon, centerLat, 135, gantryNorth, 66)
                ],
                width: 7,
                material: Cesium.Color.DARKSLATEGRAY.withAlpha(0.98),
                depthFailMaterial: Cesium.Color.DARKSLATEGRAY.withAlpha(0.98)
            }
        });
        addPresentationEntity({
            position: offsetPosition(centerLon, centerLat, 0, gantryNorth, 88),
            billboard: {
                image: signSpriteDataUri('淡江大橋'),
                width: 360,
                height: 60,
                horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
                verticalOrigin: Cesium.VerticalOrigin.CENTER,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });
        [-104, 104].forEach(function (east) {
            addPresentationEntity({
                polyline: {
                    positions: [
                        offsetPosition(centerLon, centerLat, east, gantryNorth, 4),
                        offsetPosition(centerLon, centerLat, east, gantryNorth, 70)
                    ],
                    width: 8,
                    material: Cesium.Color.DARKSLATEGRAY.withAlpha(0.98),
                    depthFailMaterial: Cesium.Color.DARKSLATEGRAY.withAlpha(0.98)
                }
            });
        });
    }

    function addDemoCloudDeck(centerLon, centerLat) {
        const clouds = [
            [-720, 2050, 620, 360, 135, 0.78],
            [-280, 2460, 760, 300, 120, 0.72],
            [250, 2150, 700, 380, 150, 0.74],
            [720, 2550, 820, 320, 130, 0.68],
            [20, 3100, 940, 430, 165, 0.62]
        ];
        clouds.forEach(function (cloud, idx) {
            addPresentationEntity({
                position: offsetPosition(centerLon, centerLat, cloud[0], cloud[1], cloud[2]),
                billboard: {
                    image: cloudSpriteDataUri(idx),
                    width: cloud[3],
                    height: cloud[4],
                    color: Cesium.Color.WHITE.withAlpha(cloud[5]),
                    disableDepthTestDistance: Number.POSITIVE_INFINITY,
                    scaleByDistance: new Cesium.NearFarScalar(700, 1.15, 4200, 0.55)
                }
            });
        });
    }

    function addDemoSkyline(centerLon, centerLat) {
        addPresentationEntity({
            position: offsetPosition(centerLon, centerLat, 80, 1920, 230),
            billboard: {
                image: skylineSpriteDataUri(),
                width: 1060,
                height: 270,
                color: Cesium.Color.WHITE.withAlpha(0.72),
                horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                scaleByDistance: new Cesium.NearFarScalar(900, 1.05, 4300, 0.62)
            }
        });
        const skyline = [
            [-520, 1650, 72, 44, 120], [-430, 1750, 58, 40, 82], [-330, 1610, 52, 52, 150],
            [-225, 1810, 72, 46, 96], [-105, 1680, 50, 48, 190], [20, 1760, 74, 54, 132],
            [145, 1600, 62, 42, 92], [255, 1830, 64, 58, 178], [370, 1710, 82, 48, 114],
            [500, 1860, 62, 42, 148], [610, 1700, 76, 46, 102]
        ];
        skyline.forEach(function (b, idx) {
            const height = b[4];
            addPresentationEntity({
                position: offsetPosition(centerLon, centerLat, b[0], b[1], height / 2),
                box: {
                    dimensions: new Cesium.Cartesian3(b[2], b[3], height),
                    material: Cesium.Color.fromCssColorString(idx % 2 ? '#788994' : '#aab6bf').withAlpha(0.84),
                    outline: true,
                    outlineColor: Cesium.Color.WHITE.withAlpha(0.12)
                }
            });
        });
    }

    function addDemoWaterAndGreen(centerLon, centerLat) {
        addPresentationEntity({
            polygon: {
                hierarchy: [
                    offsetPosition(centerLon, centerLat, -690, -320, 2),
                    offsetPosition(centerLon, centerLat, -350, -220, 2),
                    offsetPosition(centerLon, centerLat, -330, 120, 2),
                    offsetPosition(centerLon, centerLat, -750, 40, 2)
                ],
                material: Cesium.Color.fromCssColorString('#2aa7c9').withAlpha(0.2),
                outline: true,
                outlineColor: Cesium.Color.CYAN.withAlpha(0.45)
            }
        });
        addPresentationEntity({
            polygon: {
                hierarchy: [
                    offsetPosition(centerLon, centerLat, 290, -620, 2),
                    offsetPosition(centerLon, centerLat, 820, -500, 2),
                    offsetPosition(centerLon, centerLat, 760, -120, 2),
                    offsetPosition(centerLon, centerLat, 260, -250, 2)
                ],
                material: Cesium.Color.fromCssColorString('#5f9d55').withAlpha(0.34),
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.22)
            }
        });
    }

    function addPresentationEntity(options) {
        const entity = state.viewer.entities.add(options);
        state.presentationEntities.push(entity);
        return entity;
    }

    function modelAssetUri(assetId) {
        return apiBase + '/model_asset.php?id=' + encodeURIComponent(assetId);
    }

    function cloudSpriteDataUri(seed) {
        const offset = seed % 2 === 0 ? 8 : 18;
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 130">
                <filter id="soft"><feGaussianBlur stdDeviation="3"/></filter>
                <g filter="url(#soft)" fill="white">
                    <ellipse cx="${72 + offset}" cy="78" rx="64" ry="32"/>
                    <ellipse cx="${135 + offset}" cy="58" rx="78" ry="42"/>
                    <ellipse cx="${212 + offset}" cy="68" rx="82" ry="38"/>
                    <ellipse cx="${280 + offset}" cy="82" rx="58" ry="28"/>
                    <rect x="${58 + offset}" y="72" width="246" height="42" rx="22"/>
                </g>
            </svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    function skylineSpriteDataUri() {
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300">
                <defs>
                    <linearGradient id="city" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0" stop-color="#6f7f8b"/>
                        <stop offset="1" stop-color="#2f3f49"/>
                    </linearGradient>
                </defs>
                <g fill="url(#city)">
                    <rect x="40" y="186" width="70" height="92"/>
                    <rect x="126" y="162" width="48" height="116"/>
                    <rect x="192" y="130" width="92" height="148"/>
                    <rect x="312" y="172" width="60" height="106"/>
                    <rect x="398" y="108" width="56" height="170"/>
                    <rect x="472" y="74" width="64" height="204"/>
                    <rect x="552" y="138" width="116" height="140"/>
                    <rect x="694" y="98" width="76" height="180"/>
                    <rect x="794" y="148" width="132" height="130"/>
                    <rect x="950" y="118" width="54" height="160"/>
                    <rect x="1028" y="168" width="86" height="110"/>
                    <polygon points="104,186 140,122 176,186"/>
                    <polygon points="846,148 902,84 958,148"/>
                    <rect x="0" y="278" width="1200" height="22"/>
                </g>
                <g fill="#d8e2e8" opacity="0.22">
                    <rect x="210" y="150" width="12" height="90"/>
                    <rect x="238" y="150" width="12" height="90"/>
                    <rect x="488" y="98" width="10" height="132"/>
                    <rect x="512" y="98" width="10" height="132"/>
                    <rect x="720" y="122" width="12" height="112"/>
                    <rect x="746" y="122" width="12" height="112"/>
                </g>
            </svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    function signSpriteDataUri(text) {
        const safeText = escapeHtml(text);
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 116">
                <rect x="4" y="4" width="712" height="108" rx="6" fill="#050505" stroke="#f8fafc" stroke-width="4"/>
                <rect x="26" y="18" width="668" height="80" rx="2" fill="#101010"/>
                <path d="M24 58 H170 M550 58 H696" stroke="#f8fafc" stroke-width="7" stroke-linecap="square"/>
                <path d="M54 42 L24 58 L54 74 M666 42 L696 58 L666 74" fill="none" stroke="#f8fafc" stroke-width="7" stroke-linecap="square" stroke-linejoin="round"/>
                <text x="360" y="74" font-family="Segoe UI, Arial, sans-serif" font-size="52" font-weight="700" fill="#f8fafc" text-anchor="middle">${safeText}</text>
            </svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    function onMapClick(movement) {
        const cartographic = windowPositionToCartographic(movement.position);
        if (!cartographic) {
            return;
        }
        const lon = Cesium.Math.toDegrees(cartographic.longitude);
        const lat = Cesium.Math.toDegrees(cartographic.latitude);
        const height = Math.max(0, cartographic.height || 0);

        if (state.mode === 'add-tree') {
            createTreeAt(lon, lat, height);
            return;
        }

        if (state.mode === 'draw-scatter') {
            state.drawingPoints.push([round(lon, 7), round(lat, 7)]);
            updateDrawingEntity();
            $('#scatterMeta').text(state.drawingPoints.length + ' 點');
            return;
        }

        if (state.mode === 'add-scene-point') {
            createScenePointAt(lon, lat, height);
            return;
        }

        if (state.mode === 'draw-scene-line' || state.mode === 'draw-scene-polygon') {
            const geometryType = state.mode === 'draw-scene-line' ? 'LINESTRING' : 'POLYGON';
            $('#sceneGeometryType').val(geometryType);
            state.sceneDraftPoints.push([round(lon, 7), round(lat, 7)]);
            updateSceneDraftEntity();
            $('#sceneDraftMeta').text(geometryType === 'LINESTRING' ? state.sceneDraftPoints.length + ' 點線段' : state.sceneDraftPoints.length + ' 點面');
            return;
        }

        const picked = state.viewer.scene.pick(movement.position);
        const props = picked && picked.id && picked.id.properties ? picked.id.properties : null;
        const treeId = props && props.treeId ? props.treeId.getValue() : null;
        const itemId = props && props.itemId ? props.itemId.getValue() : null;
        const externalBuildingId = props && props.externalBuildingId ? props.externalBuildingId.getValue() : null;
        if (treeId) {
            selectTree(Number(treeId));
        } else if (itemId) {
            selectSceneItem(Number(itemId));
        } else if (externalBuildingId) {
            showExternalBuilding(String(externalBuildingId));
        }
    }

    function onMouseMove(movement) {
        const cartographic = windowPositionToCartographic(movement.endPosition);
        if (!cartographic) {
            $('#coordLabel').text('-');
            return;
        }
        $('#coordLabel').text(
            round(Cesium.Math.toDegrees(cartographic.longitude), 6) + ', ' +
            round(Cesium.Math.toDegrees(cartographic.latitude), 6)
        );
    }

    function createTreeAt(lon, lat, height) {
        const asset = findById(state.assets, 'asset_id', Number($('#assetSelect').val())) || {};
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'create',
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: '點樹 ' + new Date().toLocaleTimeString('zh-TW', { hour12: false }),
            lon: round(lon, 7),
            lat: round(lat, 7),
            height_m: round(height, 2),
            scale: Number(asset.default_scale || 1),
            rotation_deg: Math.floor(Math.random() * 360)
        }).then(function (resp) {
            state.trees.push(resp.item);
            renderTree(resp.item);
            selectTree(Number(resp.tree_id));
            updateCountBadge();
            window.dialogMyBoxOn('樹點已建立', '完成', 'success');
        });
    }

    function selectTree(treeId) {
        state.selectedTreeId = treeId;
        const tree = state.trees.find(item => Number(item.tree_id) === treeId);
        if (!tree) {
            return;
        }
        $('#treeId').val(tree.tree_id);
        $('#treeName').val(tree.name);
        $('#treeLon').val(tree.lon);
        $('#treeLat').val(tree.lat);
        $('#treeHeight').val(tree.height_m);
        $('#treeScale').val(tree.scale);
        $('#treeRotation').val(tree.rotation_deg);
        $('#treeCrown').val(tree.crown_radius_m);
        $('#layerSelect').val(tree.layer_id);
        $('#assetSelect').val(tree.asset_id);
        const entity = state.treeEntities.get(treeId);
        if (entity) {
            state.viewer.selectedEntity = entity;
        }
    }

    function saveSelectedTree() {
        const treeId = Number($('#treeId').val());
        if (!treeId) {
            window.dialogMyBoxOn('尚未選取樹點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'update',
            tree_id: treeId,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: $('#treeName').val(),
            lon: Number($('#treeLon').val()),
            lat: Number($('#treeLat').val()),
            height_m: Number($('#treeHeight').val()),
            scale: Number($('#treeScale').val()),
            rotation_deg: Number($('#treeRotation').val()),
            crown_radius_m: Number($('#treeCrown').val())
        }).then(function (resp) {
            const idx = state.trees.findIndex(item => Number(item.tree_id) === treeId);
            if (idx >= 0) {
                state.trees[idx] = resp.item;
            }
            renderTrees();
            selectTree(treeId);
            window.dialogMyBoxOn('樹點已更新', '完成', 'success');
        });
    }

    function deleteSelectedTree() {
        const treeId = Number($('#treeId').val());
        if (!treeId) {
            window.dialogMyBoxOn('尚未選取樹點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'delete',
            tree_id: treeId
        }).then(function () {
            state.trees = state.trees.filter(item => Number(item.tree_id) !== treeId);
            $('#treeId').val('');
            $('#treeName').val('');
            state.selectedTreeId = null;
            renderTrees();
            updateCountBadge();
            window.dialogMyBoxOn('樹點已刪除', '完成', 'success');
        });
    }

    function createScenePointAt(lon, lat, height) {
        $('#sceneGeometryType').val('POINT');
        const payload = scenePayload('create');
        payload.lon = round(lon, 7);
        payload.lat = round(lat, 7);
        payload.height_m = Number($('#sceneHeight').val() || height || 0);
        window.myAjax_async_json(apiBase + '/scene_items.php', payload).then(function (resp) {
            state.sceneItems.push(resp.item);
            renderSceneItem(resp.item);
            selectSceneItem(Number(resp.item_id));
            updateCountBadge();
            window.dialogMyBoxOn('場景元件已建立', '完成', 'success');
        });
    }

    function saveSceneItem() {
        const itemId = Number($('#sceneItemId').val());
        const hasDraft = state.sceneDraftPoints.length > 0 && $('#sceneGeometryType').val() !== 'POINT';
        const payload = scenePayload(itemId && !hasDraft ? 'update' : 'create');
        if (itemId && !hasDraft) {
            payload.item_id = itemId;
            const current = state.sceneItems.find(item => Number(item.item_id) === itemId);
            addExistingGeometryToPayload(payload, current);
        } else {
            if ($('#sceneGeometryType').val() === 'POINT') {
                window.dialogMyBoxOn('點狀元件請用地圖放置', '提醒', 'error');
                return;
            }
            if (($('#sceneGeometryType').val() === 'LINESTRING' && state.sceneDraftPoints.length < 2)
                || ($('#sceneGeometryType').val() === 'POLYGON' && state.sceneDraftPoints.length < 3)) {
                window.dialogMyBoxOn('線至少 2 點，面至少 3 點。', '提醒', 'error');
                return;
            }
            payload.coordinates = JSON.stringify(state.sceneDraftPoints);
        }

        window.myAjax_async_json(apiBase + '/scene_items.php', payload).then(function (resp) {
            const idx = state.sceneItems.findIndex(item => Number(item.item_id) === Number(resp.item.item_id));
            if (idx >= 0) {
                state.sceneItems[idx] = resp.item;
            } else {
                state.sceneItems.push(resp.item);
            }
            clearSceneDraft();
            renderSceneItems();
            selectSceneItem(Number(resp.item.item_id));
            updateCountBadge();
            window.dialogMyBoxOn('場景元件已儲存', '完成', 'success');
        });
    }

    function deleteSceneItem() {
        const itemId = Number($('#sceneItemId').val());
        if (!itemId) {
            window.dialogMyBoxOn('尚未選取場景元件', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/scene_items.php', {
            action: 'delete',
            item_id: itemId
        }).then(function () {
            state.sceneItems = state.sceneItems.filter(item => Number(item.item_id) !== itemId);
            $('#sceneItemId').val('');
            state.selectedSceneItemId = null;
            renderSceneItems();
            updateCountBadge();
            window.dialogMyBoxOn('場景元件已刪除', '完成', 'success');
        });
    }

    function selectSceneItem(itemId) {
        state.selectedSceneItemId = itemId;
        const item = state.sceneItems.find(row => Number(row.item_id) === itemId);
        if (!item) {
            return;
        }
        $('#sceneItemId').val(item.item_id);
        $('#sceneTypeSelect').val(item.item_type);
        $('#sceneGeometryType').val(item.geometry_type);
        fillSceneLayerSelect();
        fillSceneAssetSelect();
        $('#sceneLayerSelect').val(item.layer_id);
        $('#sceneAssetSelect').val(item.asset_id);
        $('#sceneName').val(item.name);
        $('#sceneWidth').val(item.width_m);
        $('#sceneLength').val(item.length_m);
        $('#sceneHeight').val(item.height_m);
        $('#sceneRotation').val(item.rotation_deg);
        $('#sceneColor').val(item.color || sceneTypeMeta[item.item_type]?.color || '#e3b44b');
        $('#sceneOpacity').val(item.opacity);
        $('#sceneDraftMeta').text('已選取 #' + item.item_id + ' / ' + (sceneTypeMeta[item.item_type]?.label || item.item_type));
        const entity = state.sceneEntities.get(itemId);
        if (entity) {
            state.viewer.selectedEntity = entity;
        }
    }

    function previewScatter() {
        if (state.drawingPoints.length < 3) {
            window.dialogMyBoxOn('散佈區至少需要 3 點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/scatter.php', scatterPayload('preview')).then(function (resp) {
            clearPreviewEntities();
            resp.points.forEach(function (point) {
                const entity = state.viewer.entities.add({
                    position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat, point.height_m || 0),
                    point: {
                        pixelSize: 6,
                        color: Cesium.Color.CYAN.withAlpha(0.75),
                        outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
                        outlineWidth: 1,
                        disableDepthTestDistance: Number.POSITIVE_INFINITY
                    }
                });
                state.previewEntities.push(entity);
            });
            $('#scatterMeta').text(resp.generated_count + ' 株 / ' + Math.round(resp.area_m2) + ' m2');
        });
    }

    function commitScatter() {
        if (state.drawingPoints.length < 3) {
            window.dialogMyBoxOn('散佈區至少需要 3 點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/scatter.php', scatterPayload('commit')).then(function (resp) {
            window.dialogMyBoxOn('散佈寫入 ' + resp.generated_count + ' 株', '完成', 'success');
            clearScatterDraft();
            loadTrees();
        });
    }

    function scatterPayload(action) {
        return {
            action: action,
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: $('#scatterName').val(),
            polygon: JSON.stringify(state.drawingPoints),
            density_per_ha: Number($('#scatterDensity').val()),
            seed: Number($('#scatterSeed').val()),
            min_scale: Number($('#scatterMinScale').val()),
            max_scale: Number($('#scatterMaxScale').val())
        };
    }

    function uploadCsv() {
        const file = document.getElementById('csvFile').files[0];
        if (!file) {
            window.dialogMyBoxOn('尚未選取 CSV', '提醒', 'error');
            return;
        }
        const form = new FormData();
        form.append('file', file);
        form.append('project_id', state.project.project_id);
        form.append('version_id', state.version.version_id);
        form.append('layer_id', Number($('#layerSelect').val()));
        form.append('asset_id', Number($('#assetSelect').val()));
        window.myAjax_async_json(apiBase + '/import_csv.php', form, { method: 'POST', timeout: 120000 }).then(function (resp) {
            window.dialogMyBoxOn('匯入 ' + resp.imported + ' 筆，錯誤 ' + resp.error_count + ' 筆', 'CSV', 'success');
            loadTrees();
        });
    }

    function setMode(mode) {
        state.mode = mode;
        $('.tool-button[data-mode]').removeClass('active');
        $('.tool-button[data-mode="' + mode + '"]').addClass('active');
        if (mode === 'draw-scene-line') {
            clearSceneSelection();
            $('#sceneGeometryType').val('LINESTRING');
            if ($('#sceneTypeSelect').val() === 'building' || $('#sceneTypeSelect').val() === 'object') {
                $('#sceneTypeSelect').val('road');
                syncSceneTypeDefaults();
            }
        }
        if (mode === 'draw-scene-polygon') {
            clearSceneSelection();
            $('#sceneGeometryType').val('POLYGON');
            if ($('#sceneTypeSelect').val() === 'building' || $('#sceneTypeSelect').val() === 'road' || $('#sceneTypeSelect').val() === 'object') {
                $('#sceneTypeSelect').val('ground');
                syncSceneTypeDefaults();
            }
        }
        if (mode === 'add-scene-point') {
            clearSceneSelection();
            $('#sceneGeometryType').val('POINT');
        }
        const labelMap = {
            'add-tree': '點樹',
            'draw-scatter': '散佈區',
            'add-scene-point': '放置元件',
            'draw-scene-line': '畫線元件',
            'draw-scene-polygon': '畫面元件',
            'select': '選取'
        };
        const label = labelMap[mode] || '選取';
        $('#modeLabel').text(label);
    }

    function updateDrawingEntity() {
        if (state.drawingEntity) {
            state.viewer.entities.remove(state.drawingEntity);
            state.drawingEntity = null;
        }
        const positions = state.drawingPoints.map(p => Cesium.Cartesian3.fromDegrees(p[0], p[1], 0));
        if (positions.length === 0) {
            return;
        }
        if (positions.length >= 3) {
            state.drawingEntity = state.viewer.entities.add({
                polygon: {
                    hierarchy: positions,
                    material: Cesium.Color.fromCssColorString('#26b8c7').withAlpha(0.24),
                    outline: true,
                    outlineColor: Cesium.Color.CYAN
                },
                polyline: {
                    positions: positions.concat([positions[0]]),
                    width: 2,
                    material: Cesium.Color.CYAN
                }
            });
        } else {
            state.drawingEntity = state.viewer.entities.add({
                polyline: {
                    positions: positions,
                    width: 2,
                    material: Cesium.Color.CYAN
                }
            });
        }
    }

    function clearScatterDraft() {
        state.drawingPoints = [];
        if (state.drawingEntity) {
            state.viewer.entities.remove(state.drawingEntity);
            state.drawingEntity = null;
        }
        clearPreviewEntities();
        $('#scatterMeta').text('0 點');
    }

    function clearPreviewEntities() {
        state.previewEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.previewEntities = [];
    }

    function syncSelectedTreeDefaults() {
        if (!$('#treeId').val()) {
            const asset = findById(state.assets, 'asset_id', Number($('#assetSelect').val()));
            if (asset) {
                $('#treeScale').val(asset.default_scale || 1);
            }
        }
    }

    function syncSceneTypeDefaults() {
        const type = $('#sceneTypeSelect').val() || 'building';
        const meta = sceneTypeMeta[type] || sceneTypeMeta.object;
        $('#sceneGeometryType').val(meta.geometry);
        $('#sceneName').val(meta.label);
        $('#sceneWidth').val(meta.width);
        $('#sceneLength').val(meta.length);
        $('#sceneHeight').val(meta.height);
        $('#sceneColor').val(meta.color);
        $('#sceneOpacity').val(meta.opacity);
        fillSceneLayerSelect();
        fillSceneAssetSelect();
        syncSceneAssetDefaults();
        clearSceneDraft();
    }

    function syncSceneAssetDefaults() {
        const asset = findById(state.assets, 'asset_id', Number($('#sceneAssetSelect').val()));
        if (!asset) {
            return;
        }
        const metadata = parseJson(asset.metadata_json, {});
        if (metadata.color) {
            $('#sceneColor').val(metadata.color);
        }
        if (metadata.opacity) {
            $('#sceneOpacity').val(metadata.opacity);
        }
        if (asset.default_height !== undefined && asset.default_height !== null) {
            $('#sceneHeight').val(asset.default_height);
        }
    }

    function scenePayload(action) {
        return {
            action: action,
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            layer_id: Number($('#sceneLayerSelect').val()),
            asset_id: Number($('#sceneAssetSelect').val()),
            item_type: $('#sceneTypeSelect').val(),
            geometry_type: $('#sceneGeometryType').val(),
            name: $('#sceneName').val(),
            width_m: Number($('#sceneWidth').val()),
            length_m: Number($('#sceneLength').val()),
            height_m: Number($('#sceneHeight').val()),
            rotation_deg: Number($('#sceneRotation').val()),
            color: $('#sceneColor').val(),
            opacity: Number($('#sceneOpacity').val())
        };
    }

    function addExistingGeometryToPayload(payload, item) {
        const geometry = parseJson(item && item.geometry_json, null);
        if (!geometry) {
            return;
        }
        payload.geometry_type = item.geometry_type;
        if (item.geometry_type === 'POINT') {
            payload.lon = item.lon;
            payload.lat = item.lat;
        } else if (item.geometry_type === 'LINESTRING') {
            payload.coordinates = JSON.stringify(geometry.coordinates);
        } else if (item.geometry_type === 'POLYGON') {
            payload.coordinates = JSON.stringify(geometry.coordinates[0] || []);
        }
    }

    function updateSceneDraftEntity() {
        if (state.sceneDraftEntity) {
            state.viewer.entities.remove(state.sceneDraftEntity);
            state.sceneDraftEntity = null;
        }
        const positions = state.sceneDraftPoints.map(p => Cesium.Cartesian3.fromDegrees(p[0], p[1], 0));
        if (positions.length === 0) {
            return;
        }
        const geometryType = $('#sceneGeometryType').val();
        if (geometryType === 'POLYGON' && positions.length >= 3) {
            state.sceneDraftEntity = state.viewer.entities.add({
                polygon: {
                    hierarchy: positions,
                    material: Cesium.Color.fromCssColorString($('#sceneColor').val() || '#74a05f').withAlpha(0.28),
                    outline: true,
                    outlineColor: Cesium.Color.WHITE
                },
                polyline: {
                    positions: positions.concat([positions[0]]),
                    width: 2,
                    material: Cesium.Color.WHITE
                }
            });
        } else {
            state.sceneDraftEntity = state.viewer.entities.add({
                polyline: {
                    positions: positions,
                    width: Math.max(2, Number($('#sceneWidth').val() || 4)),
                    material: Cesium.Color.fromCssColorString($('#sceneColor').val() || '#656a6d').withAlpha(0.75)
                }
            });
        }
    }

    function clearSceneDraft() {
        state.sceneDraftPoints = [];
        if (state.sceneDraftEntity) {
            state.viewer.entities.remove(state.sceneDraftEntity);
            state.sceneDraftEntity = null;
        }
        if (!$('#sceneItemId').val()) {
            $('#sceneDraftMeta').text('點：直接放置；線/面：點選地圖後按儲存元件');
        }
    }

    function clearSceneSelection() {
        $('#sceneItemId').val('');
        state.selectedSceneItemId = null;
        $('#sceneDraftMeta').text('點：直接放置；線/面：點選地圖後按儲存元件');
    }

    function updateCountBadge() {
        const total = state.trees.length + state.sceneItems.length + state.externalBuildings.length;
        $('#treeCountBadge').text(total).attr('title', '樹 ' + state.trees.length + ' / 元件 ' + state.sceneItems.length + ' / 新北建物 ' + state.externalBuildings.length);
    }

    function showExternalBuilding(externalBuildingId) {
        const building = state.externalBuildings.find(function (item) {
            return String(item.ogc_fid || item.build_id) === String(externalBuildingId);
        });
        if (!building) {
            return;
        }
        const text = 'ID ' + (building.build_id || building.ogc_fid) + ' / 高 ' + building.height_m + 'm / 距離 ' + round(building.distance_m, 1) + 'm';
        $('#buildingMeta').text(text);
        window.dialogMyBoxOn(text, '新北建物', 'info');
    }

    function zoomHome() {
        const project = state.project || boot.defaultProject;
        const lon = Number(project.center_lon || project.centerLon || boot.defaultProject.center_lon);
        const lat = Number(project.center_lat || project.centerLat || boot.defaultProject.center_lat);
        const center = Cesium.Cartesian3.fromDegrees(lon, lat, Number(project.center_height || 0));
        const camera = parseJson(project.camera_json, boot.defaultProject.camera || {});
        state.viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, Number(camera.range || 1800)), {
            duration: 0.8,
            offset: new Cesium.HeadingPitchRange(
                Cesium.Math.toRadians(Number(camera.heading || 0)),
                Cesium.Math.toRadians(Number(camera.pitch || -45)),
                Number(camera.range || 1800)
            )
        });
    }

    function updateExportLinks() {
        if (!state.project || !state.version) {
            return;
        }
        const base = apiBase + '/export.php?project_id=' + encodeURIComponent(state.project.project_id)
            + '&version_id=' + encodeURIComponent(state.version.version_id);
        $('#exportGeoJson').attr('href', base + '&format=geojson');
        $('#exportCsv').attr('href', base + '&format=csv');
        $('#exportManifest').attr('href', base + '&format=manifest');
    }

    function windowPositionToCartographic(position) {
        if (!position || !state.viewer) {
            return null;
        }
        let cartesian = null;
        if (state.viewer.scene.pickPositionSupported) {
            cartesian = state.viewer.scene.pickPosition(position);
        }
        if (!Cesium.defined(cartesian)) {
            cartesian = state.viewer.camera.pickEllipsoid(position, state.viewer.scene.globe.ellipsoid);
        }
        if (!Cesium.defined(cartesian)) {
            return null;
        }
        return Cesium.Cartographic.fromCartesian(cartesian);
    }

    function currentViewCenter() {
        const canvas = state.viewer.scene.canvas;
        const cartographic = windowPositionToCartographic(new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2));
        if (cartographic) {
            return {
                lon: Cesium.Math.toDegrees(cartographic.longitude),
                lat: Cesium.Math.toDegrees(cartographic.latitude)
            };
        }
        const project = state.project || boot.defaultProject;
        return {
            lon: Number(project.center_lon || project.centerLon || boot.defaultProject.center_lon),
            lat: Number(project.center_lat || project.centerLat || boot.defaultProject.center_lat)
        };
    }

    function offsetPosition(lon, lat, eastMeters, northMeters, heightMeters) {
        const origin = Cesium.Cartesian3.fromDegrees(Number(lon), Number(lat), 0);
        const transform = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
        const local = new Cesium.Cartesian3(Number(eastMeters), Number(northMeters), Number(heightMeters || 0));
        return Cesium.Matrix4.multiplyByPoint(transform, local, new Cesium.Cartesian3());
    }

    function wrapRange(value, min, max) {
        const size = max - min;
        let wrapped = value;
        while (wrapped > max) {
            wrapped -= size;
        }
        while (wrapped < min) {
            wrapped += size;
        }
        return wrapped;
    }

    function findById(items, key, id) {
        return (items || []).find(item => Number(item[key]) === Number(id));
    }

    function parseJson(value, fallback) {
        if (!value) {
            return fallback;
        }
        if (typeof value === 'object') {
            return value;
        }
        try {
            return JSON.parse(value);
        } catch (e) {
            return fallback;
        }
    }

    function parseWktPolygonHierarchies(wkt) {
        const text = String(wkt || '').trim().replace(/^SRID=\d+;/i, '');
        if (!text) {
            return [];
        }
        if (/^GEOMETRYCOLLECTION/i.test(text)) {
            return splitWktTopLevel(wktInner(text)).flatMap(parseWktPolygonHierarchies);
        }
        if (/^MULTIPOLYGON/i.test(text)) {
            return splitWktTopLevel(wktInner(text)).flatMap(polygonPartToHierarchy);
        }
        if (/^POLYGON/i.test(text)) {
            return polygonPartToHierarchy(wktInner(text));
        }
        return [];
    }

    function polygonPartToHierarchy(part) {
        let body = String(part || '').trim();
        if (body.startsWith('((') && body.endsWith('))') && parensWrapWholeText(body)) {
            body = body.slice(1, -1).trim();
        }
        const rings = splitWktTopLevel(body)
            .map(stripOuterParens)
            .map(parseWktRing)
            .filter(ring => ring.length >= 3);
        if (!rings.length) {
            return [];
        }
        const outer = Cesium.Cartesian3.fromDegreesArray(rings[0].flat());
        const holes = rings.slice(1).map(function (ring) {
            return new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(ring.flat()));
        });
        return [new Cesium.PolygonHierarchy(outer, holes)];
    }

    function parseWktRing(text) {
        return String(text || '').split(',').map(function (pair) {
            const parts = pair.trim().split(/\s+/).map(Number);
            return [parts[0], parts[1]];
        }).filter(function (point) {
            return Number.isFinite(point[0]) && Number.isFinite(point[1]);
        });
    }

    function wktInner(text) {
        const start = text.indexOf('(');
        const end = text.lastIndexOf(')');
        if (start < 0 || end <= start) {
            return '';
        }
        return text.slice(start + 1, end).trim();
    }

    function stripOuterParens(text) {
        let value = String(text || '').trim();
        while (value.startsWith('(') && value.endsWith(')') && parensWrapWholeText(value)) {
            value = value.slice(1, -1).trim();
        }
        return value;
    }

    function parensWrapWholeText(text) {
        let depth = 0;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '(') {
                depth++;
            } else if (ch === ')') {
                depth--;
                if (depth === 0 && i < text.length - 1) {
                    return false;
                }
            }
            if (depth < 0) {
                return false;
            }
        }
        return depth === 0;
    }

    function splitWktTopLevel(text) {
        const parts = [];
        let depth = 0;
        let start = 0;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '(') {
                depth++;
            } else if (ch === ')') {
                depth--;
            } else if (ch === ',' && depth === 0) {
                parts.push(text.slice(start, i).trim());
                start = i + 1;
            }
        }
        const tail = text.slice(start).trim();
        if (tail) {
            parts.push(tail);
        }
        return parts;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function round(value, digits) {
        const scale = Math.pow(10, digits);
        return Math.round(Number(value) * scale) / scale;
    }

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function setSaving(text) {
        $('#saveLabel').text(text);
    }
})();

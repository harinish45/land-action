// LandAction - Interactive 3D Spatial Terrain / Parcel Grid & Action Pins (Three.js r128)
(function() {
  'use strict';

  const FALLBACK_PARCELS = [
    { survey_number: '112/5', village: 'Karapakkam', taluk: 'Sholinganallur', district: 'Chennai', guideline_value: { current_rate_sqft: 4850 }, zoning: { zone_name: 'Primary Residential Zone', zone_code: 'PR-01', fsi_max_achievable: 3.25, crz_applicable: false, water_body_within_15m: false, cersai_open_charge: false } },
    { survey_number: '163/2', village: 'Sholinganallur', taluk: 'Sholinganallur', district: 'Chennai', guideline_value: { current_rate_sqft: 5200 }, zoning: { zone_name: 'Commercial Zone', zone_code: 'CM-02', fsi_max_achievable: 3.25, crz_applicable: false, water_body_within_15m: false, cersai_open_charge: false } },
    { survey_number: '42/2', village: 'Velachery', taluk: 'Velachery', district: 'Chennai', guideline_value: { current_rate_sqft: 7500 }, zoning: { zone_name: 'Mixed Residential Zone', zone_code: 'MR-01', fsi_max_achievable: 2.5, crz_applicable: false, water_body_within_15m: false, cersai_open_charge: false } },
    { survey_number: '100/1', village: 'Jayankondam', taluk: 'Udayarpalayam', district: 'Ariyalur', guideline_value: { current_rate_sqft: 2100 }, zoning: { zone_name: 'Agricultural Zone', zone_code: 'AG-01', fsi_max_achievable: 1.5, crz_applicable: false, water_body_within_15m: false, cersai_open_charge: false } }
  ];

  let parcels = [];
  let colorMode = 'price'; // 'price' | 'zoning' | 'safety'
  let selectedSurvey = '112/5';
  let hoveredMesh = null;
  let initialized = false;
  let reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Three.js scene references
  let renderer, scene, camera, raycaster, pointer;
  let parcelEntries = [];
  let pinEntries = [];
  let animationFrameId = null;
  let clock = null;

  // Custom spherical orbit state (no THREE.OrbitControls needed)
  const orbit = {
    theta: 0.68,
    phi: 0.92,
    radius: 15.5,
    targetTheta: 0.68,
    targetPhi: 0.92,
    targetRadius: 15.5,
    isDragging: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    dragDist: 0,
    autoRotate: true
  };

  function getSafetyScore(parcel) {
    const z = parcel.zoning || {};
    let score = 98;
    if (z.crz_applicable) score -= 14;
    if (z.water_body_within_15m) score -= 18;
    if (z.cersai_open_charge) score -= 12;
    if (z.temple_land_match || z.waqf_land_match || z.forest_reserve_match) score -= 22;
    return Math.max(45, score);
  }

  function getColorForParcel(parcel, mode) {
    const z = parcel.zoning || {};
    const rate = parcel.guideline_value?.current_rate_sqft || 2500;
    if (mode === 'zoning') {
      const name = String(z.zone_name || '').toLowerCase();
      if (name.includes('commercial')) return 0xff6725;
      if (name.includes('mixed')) return 0x0ea5e9;
      if (name.includes('industrial')) return 0xa855f7;
      if (name.includes('agri')) return 0x84cc16;
      return 0x10b981;
    }
    if (mode === 'safety') {
      const score = getSafetyScore(parcel);
      if (score >= 90) return 0x10b981;
      if (score >= 75) return 0xf59e0b;
      return 0xf43f5e;
    }
    // 'price' elevation coloring
    if (rate >= 6000) return 0xff6725;
    if (rate >= 4000) return 0xf59e0b;
    if (rate >= 2000) return 0x0ea5e9;
    return 0x10b981;
  }

  function getHeightForParcel(parcel, mode) {
    const z = parcel.zoning || {};
    const rate = parcel.guideline_value?.current_rate_sqft || 2500;
    if (mode === 'zoning') {
      const fsi = Number(z.fsi_max_achievable) || 2.0;
      return Math.min(3.6, Math.max(0.55, fsi * 0.95));
    }
    if (mode === 'safety') {
      const score = getSafetyScore(parcel);
      return Math.min(3.4, Math.max(0.6, (score / 100) * 3.0));
    }
    return Math.min(3.8, Math.max(0.45, (rate / 9000) * 3.4));
  }

  async function init() {
    if (initialized) return;
    initialized = true;

    const stage = document.getElementById('spatial-3d-stage');
    const canvas = document.getElementById('spatial-3d-canvas');
    if (!stage || !canvas) return;

    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = (e) => { reducedMotion = e.matches; };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }

    try {
      const res = await fetch('/data/tn_registers.json');
      const data = await res.json();
      const raw = data.sample_parcels || FALLBACK_PARCELS;
      parcels = raw.slice(0, 20);
    } catch {
      parcels = FALLBACK_PARCELS;
    }

    bindModeControls();

    if (typeof window.THREE === 'undefined') {
      init2DFallback(stage, canvas);
      updateHud(parcels[0]);
      return;
    }

    try {
      initWebGLScene(stage, canvas);
      updateHud(parcels.find(p => p.survey_number === selectedSurvey) || parcels[0]);
    } catch {
      init2DFallback(stage, canvas);
      updateHud(parcels[0]);
    }
  }

  function bindModeControls() {
    const modeBtns = document.querySelectorAll('[data-3d-mode]');
    modeBtns.forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        modeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        colorMode = btn.getAttribute('data-3d-mode') || 'price';
        applyVisualMode();
      });
    });

    const resetBtn = document.getElementById('spatial-3d-reset');
    if (resetBtn && !resetBtn.dataset.bound) {
      resetBtn.dataset.bound = '1';
      resetBtn.addEventListener('click', () => {
        orbit.targetTheta = 0.68;
        orbit.targetPhi = 0.92;
        orbit.targetRadius = 15.5;
        orbit.autoRotate = !reducedMotion;
      });
    }
  }

  function initWebGLScene(stage, canvas) {
    const THREE = window.THREE;
    const width = Math.max(stage.clientWidth || 520, 280);
    const height = Math.max(stage.clientHeight || 390, 280);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080d1a, 0.025);

    camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    clock = new THREE.Clock();
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2(-99, -99);

    // Lighting
    const ambient = new THREE.AmbientLight(0x94a3b8, 0.75);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.65);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffffff, 1.05);
    sun.position.set(10, 16, 10);
    scene.add(sun);

    const rim = new THREE.PointLight(0xff6725, 1.4, 30);
    rim.position.set(-7, 7, -6);
    scene.add(rim);

    // Subtle contoured terrain base
    const terrainGeo = new THREE.PlaneGeometry(24, 20, 32, 32);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const edgeDist = Math.max(Math.abs(x) - 5.5, Math.abs(z) - 4.5, 0);
      const wave = edgeDist > 0 ? Math.sin(x * 0.5) * Math.cos(z * 0.5) * 0.35 - edgeDist * 0.08 : -0.05;
      posAttr.setY(i, wave);
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.9,
      metalness: 0.15,
      wireframe: false
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.position.y = -0.05;
    scene.add(terrain);

    // Cadastral reference grid
    const grid = new THREE.GridHelper(22, 22, 0x334155, 0x1e293b);
    grid.position.y = 0.01;
    scene.add(grid);

    // OMR highway corridor strip across the cadastral grid
    const roadGeo = new THREE.BoxGeometry(14.5, 0.05, 0.55);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x78350f,
      emissiveIntensity: 0.55,
      roughness: 0.5
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(0, 0.03, -0.05);
    scene.add(road);

    // Build 5x4 parcel grid
    buildParcelGrid(THREE);

    // Pointer & wheel interactions
    bindCanvasInteractions(stage, canvas);

    // Resize observer
    const handleResize = () => {
      if (!renderer || !camera || !stage) return;
      const w = Math.max(stage.clientWidth, 260);
      const h = Math.max(stage.clientHeight, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(handleResize);
      ro.observe(stage);
    }
    window.addEventListener('resize', handleResize);

    // Start render loop
    renderLoop();
  }

  function buildParcelGrid(THREE) {
    parcelEntries = [];
    pinEntries = [];

    const cols = 5;
    const rows = 4;
    const spacingX = 2.35;
    const spacingZ = 2.25;
    const offsetX = ((cols - 1) * spacingX) / 2;
    const offsetZ = ((rows - 1) * spacingZ) / 2;

    const total = Math.min(parcels.length, cols * rows);
    for (let i = 0; i < total; i++) {
      const parcel = parcels[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * spacingX - offsetX;
      const z = row * spacingZ - offsetZ + (row >= 2 ? 0.35 : -0.35);

      const h = getHeightForParcel(parcel, colorMode);
      const hex = getColorForParcel(parcel, colorMode);

      const boxGeo = new THREE.BoxGeometry(1.72, 1, 1.52);
      const boxMat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: parcel.survey_number === selectedSurvey ? 0.42 : 0.14,
        roughness: 0.35,
        metalness: 0.25,
        transparent: true,
        opacity: 0.92
      });
      const mesh = new THREE.Mesh(boxGeo, boxMat);
      mesh.scale.y = h;
      mesh.position.set(x, h / 2, z);
      mesh.userData = { parcel, baseHeight: h, index: i };

      // Crisp cadastral edge outline
      const edges = new THREE.EdgesGeometry(boxGeo);
      const lineMat = new THREE.LineBasicMaterial({
        color: parcel.survey_number === selectedSurvey ? 0xffffff : 0x94a3b8,
        transparent: true,
        opacity: parcel.survey_number === selectedSurvey ? 0.95 : 0.45
      });
      const wireframe = new THREE.LineSegments(edges, lineMat);
      mesh.add(wireframe);

      scene.add(mesh);
      parcelEntries.push({ parcel, mesh, wireframe, lineMat, x, z, targetH: h });

      // Add pulsing action/verification pins on top 5 parcels + selected
      if (i < 5 || parcel.survey_number === selectedSurvey) {
        const pinGroup = new THREE.Group();
        pinGroup.position.set(x, h, z);

        const stemGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8);
        const stemMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.y = 0.36;
        pinGroup.add(stem);

        const headGeo = new THREE.OctahedronGeometry(0.18, 0);
        const headMat = new THREE.MeshStandardMaterial({
          color: parcel.survey_number === selectedSurvey ? 0xff6725 : 0x38bdf8,
          emissive: parcel.survey_number === selectedSurvey ? 0xff6725 : 0x0ea5e9,
          emissiveIntensity: 0.75,
          roughness: 0.2
        });
        const head = new THREE.Mesh(headGeo, headMat);
        head.position.y = 0.85;
        pinGroup.add(head);

        const haloGeo = new THREE.RingGeometry(0.24, 0.34, 24);
        haloGeo.rotateX(-Math.PI / 2);
        const haloMat = new THREE.MeshBasicMaterial({
          color: parcel.survey_number === selectedSurvey ? 0xff6725 : 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.8
        });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.position.y = 0.04;
        pinGroup.add(halo);

        scene.add(pinGroup);
        pinEntries.push({
          survey: parcel.survey_number,
          group: pinGroup,
          head,
          headMat,
          halo,
          haloMat,
          phase: i * 1.1
        });
      }
    }
  }

  function applyVisualMode() {
    for (const entry of parcelEntries) {
      const h = getHeightForParcel(entry.parcel, colorMode);
      const hex = getColorForParcel(entry.parcel, colorMode);
      entry.targetH = h;
      entry.mesh.material.color.setHex(hex);
      entry.mesh.material.emissive.setHex(hex);
    }
    const sel = parcels.find(p => p.survey_number === selectedSurvey);
    if (sel) updateHud(sel);
  }

  function bindCanvasInteractions(stage, canvas) {
    const tooltip = document.getElementById('spatial-3d-tooltip');

    canvas.addEventListener('pointerdown', (e) => {
      orbit.isDragging = true;
      orbit.autoRotate = false;
      orbit.startX = e.clientX;
      orbit.startY = e.clientY;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      orbit.dragDist = 0;
      canvas.style.cursor = 'grabbing';
    });

    window.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      }

      if (orbit.isDragging) {
        const dx = e.clientX - orbit.lastX;
        const dy = e.clientY - orbit.lastY;
        orbit.dragDist += Math.hypot(dx, dy);
        orbit.lastX = e.clientX;
        orbit.lastY = e.clientY;
        orbit.targetTheta -= dx * 0.008;
        orbit.targetPhi = Math.max(0.28, Math.min(1.32, orbit.targetPhi - dy * 0.007));
        if (tooltip) tooltip.style.display = 'none';
        return;
      }

      // Hover raycast only when pointer is over canvas
      if (e.target === canvas && raycaster && camera) {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(parcelEntries.map(p => p.mesh), false);
        if (hits.length > 0) {
          const hitMesh = hits[0].object;
          hoveredMesh = hitMesh;
          canvas.style.cursor = 'pointer';
          const p = hitMesh.userData.parcel;
          if (tooltip && p) {
            tooltip.style.display = 'block';
            tooltip.style.left = `${Math.min(rect.width - 170, Math.max(12, e.clientX - rect.left + 12))}px`;
            tooltip.style.top = `${Math.max(12, e.clientY - rect.top - 48)}px`;
            tooltip.innerHTML = `<strong>S.No ${p.survey_number}</strong> · ${p.village}<br><span>₹${p.guideline_value.current_rate_sqft.toLocaleString('en-IN')}/sq.ft · ${p.zoning?.zone_code || 'PR-01'}</span>`;
          }
        } else {
          hoveredMesh = null;
          canvas.style.cursor = 'grab';
          if (tooltip) tooltip.style.display = 'none';
        }
      } else if (tooltip) {
        tooltip.style.display = 'none';
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!orbit.isDragging) return;
      orbit.isDragging = false;
      canvas.style.cursor = hoveredMesh ? 'pointer' : 'grab';

      // Treat as click if minimal drag movement
      if (orbit.dragDist < 6 && e.target === canvas && raycaster && camera) {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(parcelEntries.map(p => p.mesh), false);
        if (hits.length > 0) {
          const p = hits[0].object.userData.parcel;
          if (p) {
            selectParcel(p.survey_number, true);
          }
        }
      }
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      orbit.targetRadius = Math.max(8.5, Math.min(24, orbit.targetRadius + e.deltaY * 0.01));
    }, { passive: false });

    canvas.addEventListener('mouseleave', () => {
      hoveredMesh = null;
      if (tooltip) tooltip.style.display = 'none';
    });
  }

  function renderLoop() {
    animationFrameId = requestAnimationFrame(renderLoop);
    if (!renderer || !scene || !camera) return;

    const elapsed = clock ? clock.getElapsedTime() : 0;

    if (orbit.autoRotate && !reducedMotion && !orbit.isDragging) {
      orbit.targetTheta += 0.0018;
    }

    orbit.theta += (orbit.targetTheta - orbit.theta) * 0.08;
    orbit.phi += (orbit.targetPhi - orbit.phi) * 0.08;
    orbit.radius += (orbit.targetRadius - orbit.radius) * 0.1;

    camera.position.x = orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta);
    camera.position.y = orbit.radius * Math.cos(orbit.phi);
    camera.position.z = orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta);
    camera.lookAt(0, 0.85, 0);

    // Smooth block height transitions & hover/selected highlights
    for (const entry of parcelEntries) {
      const isSelected = entry.parcel.survey_number === selectedSurvey;
      const isHovered = entry.mesh === hoveredMesh;
      const goalH = entry.targetH + (isSelected ? 0.28 : 0);
      entry.mesh.scale.y += (goalH - entry.mesh.scale.y) * 0.12;
      entry.mesh.position.y = entry.mesh.scale.y / 2;

      entry.mesh.material.emissiveIntensity = isSelected ? 0.48 : isHovered ? 0.34 : 0.14;
      entry.lineMat.color.setHex(isSelected ? 0xffffff : isHovered ? 0xffedd5 : 0x94a3b8);
      entry.lineMat.opacity = isSelected ? 0.95 : isHovered ? 0.8 : 0.4;
    }

    // Animate action pins & pulsing halos
    for (const pin of pinEntries) {
      const ownerEntry = parcelEntries.find(e => e.parcel.survey_number === pin.survey);
      const topY = ownerEntry ? ownerEntry.mesh.scale.y : 1.0;
      pin.group.position.y = topY;

      const isSel = pin.survey === selectedSurvey;
      pin.headMat.color.setHex(isSel ? 0xff6725 : 0x38bdf8);
      pin.headMat.emissive.setHex(isSel ? 0xff6725 : 0x0ea5e9);
      pin.haloMat.color.setHex(isSel ? 0xff6725 : 0x38bdf8);

      if (reducedMotion) {
        pin.head.position.y = 0.85;
        pin.halo.scale.set(1, 1, 1);
        pin.haloMat.opacity = 0.7;
      } else {
        pin.head.position.y = 0.85 + Math.sin(elapsed * 2.6 + pin.phase) * 0.1;
        pin.head.rotation.y = elapsed * 1.4 + pin.phase;
        const pulse = (elapsed * 0.9 + pin.phase) % 1;
        const s = 0.8 + pulse * 1.4;
        pin.halo.scale.set(s, s, 1);
        pin.haloMat.opacity = (1 - pulse) * 0.85;
      }
    }

    renderer.render(scene, camera);
  }

  function updateHud(parcel) {
    if (!parcel) return;
    const hud = document.getElementById('spatial-3d-hud');
    if (!hud) return;
    const score = getSafetyScore(parcel);
    const rate = parcel.guideline_value?.current_rate_sqft || 4850;
    const fsi = parcel.zoning?.fsi_max_achievable || 2.5;
    hud.innerHTML = `
      <div class="s3d-hud-main">
        <div>
          <span class="s3d-tag">S.No ${parcel.survey_number}</span>
          <strong>${parcel.village}, ${parcel.district}</strong>
          <div class="s3d-sub">₹${rate.toLocaleString('en-IN')}/sq.ft · ${parcel.zoning?.zone_code || 'PR-01'} · FSI ${fsi} · Safety ${score}/100</div>
        </div>
        <div class="s3d-hud-actions">
          <button class="btn btn-xs btn-primary" onclick="window.LandActionApp && window.LandActionApp.selectParcel('${parcel.survey_number}')">Verify 33 Checks</button>
          <button class="btn btn-xs btn-outline" onclick="window.LandActionApp && window.LandActionApp.openOneMap('${parcel.survey_number}')">One Map</button>
        </div>
      </div>
    `;
  }

  function selectParcel(surveyNo, notifyApp = false) {
    const found = parcels.find(p => p.survey_number === surveyNo);
    if (!found) return;
    selectedSurvey = found.survey_number;
    updateHud(found);
    if (notifyApp && window.LandActionApp && window.LandActionApp.syncSelectedParcel) {
      window.LandActionApp.syncSelectedParcel(found.survey_number, '3d');
    }
  }

  // Graceful 2D Canvas isometric fallback if WebGL is unavailable
  function init2DFallback(stage, canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const draw = () => {
      const w = Math.max(stage.clientWidth || 520, 280);
      const h = Math.max(stage.clientHeight || 390, 260);
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#090e1c';
      ctx.fillRect(0, 0, w, h);

      const cols = 5, rows = 4;
      const cx = w / 2, cy = h / 2 + 25;
      for (let i = 0; i < Math.min(parcels.length, 20); i++) {
        const p = parcels[i];
        const col = i % cols - 2;
        const row = Math.floor(i / cols) - 1.5;
        const isoX = cx + (col - row) * 44;
        const isoY = cy + (col + row) * 22;
        const bh = getHeightForParcel(p, colorMode) * 22;
        const isSel = p.survey_number === selectedSurvey;
        ctx.fillStyle = isSel ? '#ff6725' : '#1e293b';
        ctx.strokeStyle = isSel ? '#ffffff' : '#38bdf8';
        ctx.fillRect(isoX - 18, isoY - bh, 36, bh);
        ctx.strokeRect(isoX - 18, isoY - bh, 36, bh);
      }
    };
    draw();
    window.addEventListener('resize', draw);
  }

  window.LandActionSpatial3D = {
    init,
    selectParcel
  };
})();

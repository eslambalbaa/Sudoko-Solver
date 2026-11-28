/**
 * Interactive 3D SpongeBob companion powered by Three.js + GLTFLoader.
 * Loads assets/models/spongebob.glb, normalizes scale/bounds, drives all 33
 * skeletal animations cleanly, and handles pointer drag/click interactions.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ANIM_PREFIX, MASCOT_LINES, MODEL_URL, SPONGEBOB_ANIMS } from "./config.js";

export class SpongeBobMascot {
  /**
   * @param {object} options
   * @param {HTMLElement} options.viewportEl
   * @param {HTMLElement} options.loaderEl
   * @param {HTMLElement} options.loaderTextEl
   * @param {HTMLElement} options.fallbackEl
   * @param {HTMLElement} options.fallbackTextEl
   * @param {HTMLElement} options.bubbleEl
   * @param {(category: string) => void} [options.onCategoryChange]
   */
  constructor(options) {
    this.viewportEl = options.viewportEl;
    this.loaderEl = options.loaderEl;
    this.loaderTextEl = options.loaderTextEl;
    this.fallbackEl = options.fallbackEl;
    this.fallbackTextEl = options.fallbackTextEl;
    this.bubbleEl = options.bubbleEl;
    this.onCategoryChange = options.onCategoryChange || null;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.pivot = null;
    this.modelRoot = null;
    this.mixer = null;
    this.actions = new Map();
    this.currentAction = null;
    this.currentClipName = "";
    this.activeState = "idle";
    this.onClipFinishNext = null;

    this.bubbleInstanced = null;
    this.bubbleData = [];
    this._bubbleDummy = new THREE.Object3D();
    this._resizeRafId = null;
    this._isPageHidden = typeof document !== "undefined" ? document.hidden : false;
    this._onVisibilityChange = null;
    this.clock = new THREE.Clock();
    this.rafId = null;
    this.resizeObserver = null;

    // Interactive orbit/poke state
    this.isDragging = false;
    this.dragMoved = 0;
    this.lastPointerX = 0;
    this.spinVelocity = 0;
    this.pokeCount = 0;
    this.pokeResetTimer = null;
    this.lastPoolPick = new Map();
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2();

    this.isReady = false;
  }

  /** Initialize Three.js WebGL context, scene lighting, bubbles, and GLB model. */
  async init() {
    try {
      this.#setupScene();
      this.#bindPointerEvents();
      this.#startRenderLoop();
      await this.#loadModel();
      this.isReady = true;
      this.loaderEl.classList.add("is-hidden");
      this.reactIdle();
      this.say(this.#pickLine("ready"));
    } catch (err) {
      this.loaderEl.classList.add("is-hidden");
      this.fallbackEl.classList.remove("is-hidden");
      this.fallbackTextEl.textContent = `3D model unavailable (${err.message || "WebGL error"}).`;
    }
  }

  /** Set the comic speech bubble text above SpongeBob. */
  say(text) {
    if (text && this.bubbleEl) {
      this.bubbleEl.textContent = text;
    }
  }

  // --------------------------------------------------------------------------
  // Game Event Choreography API
  // --------------------------------------------------------------------------

  reactIdle() {
    this.activeState = "idle";
    const clip = this.#pickFromPool("IDLE");
    this.#playClip(clip, {
      loop: THREE.LoopOnce,
      fade: 0.35,
      onFinish: () => {
        if (this.activeState === "idle") {
          this.reactIdle();
        }
      },
    });
  }

  reactGenerate() {
    this.say(this.#pickLine("generated"));
    this.activeState = "oneshot";
    const throwClip = this.#pickFromPool("THROW");
    const landClip = this.#pickFromPool("LANDING");
    this.#playClip(throwClip, {
      loop: THREE.LoopOnce,
      fade: 0.16,
      onFinish: () => {
        this.#playClip(landClip, {
          loop: THREE.LoopOnce,
          fade: 0.16,
          onFinish: () => this.reactIdle(),
        });
      },
    });
  }

  reactSolving(speedMs) {
    this.activeState = "solving";
    const wantsRun = speedMs < 200;
    const targetClip = wantsRun ? "Run" : "Walk";
    if (this.currentClipName !== targetClip) {
      this.#playClip(targetClip, {
        loop: THREE.LoopRepeat,
        fade: 0.2,
        timeScale: wantsRun ? 1.25 : 1.0,
      });
    }
  }

  reactManualStep(assigned, kind = "ac3") {
    this.activeState = "oneshot";
    let clip;
    if (kind === "contradiction") {
      clip = this.#pickFromPool("HIT");
      this.say(this.#pickLine("contradiction"));
    } else if (kind === "backtrack_guess") {
      clip = this.#pickFromPool("JUMP");
      this.say(this.#pickLine("backtrackGuess"));
    } else {
      clip = assigned ? this.#pickFromPool("JUMP") : this.#pickFromPool("THROW");
      if (assigned) {
        this.say(this.#pickLine("assigned"));
      }
    }
    this.#playClip(clip, {
      loop: THREE.LoopOnce,
      fade: 0.14,
      timeScale: 1.2,
      onFinish: () => this.reactIdle(),
    });
  }

  reactVictory(usedBacktracking = false) {
    this.say(this.#pickLine(usedBacktracking ? "victoryHybrid" : "victory"));
    this.activeState = "victory";
    this.#playClip("Victory", { loop: THREE.LoopRepeat, fade: 0.25 });
  }

  reactStalled() {
    this.say(this.#pickLine("stalled"));
    this.activeState = "fear";
    this.#playClip("Fear Idle", { loop: THREE.LoopRepeat, fade: 0.25 });
  }

  reactConflict(keepFear = true) {
    this.say(this.#pickLine("conflict"));
    this.activeState = keepFear ? "fear" : "oneshot";
    const hitClip = this.#pickFromPool("HIT");
    this.#playClip(hitClip, {
      loop: THREE.LoopOnce,
      fade: 0.1,
      onFinish: () => {
        if (this.activeState === "fear") {
          this.#playClip("Fear Idle", { loop: THREE.LoopRepeat, fade: 0.22 });
        } else {
          this.reactIdle();
        }
      },
    });
  }

  reactUnsolvable() {
    this.say(this.#pickLine("unsolvable"));
    this.activeState = "fear";
    const deathClip = this.#pickFromPool("DEATH");
    this.#playClip(deathClip, {
      loop: THREE.LoopOnce,
      fade: 0.15,
      onFinish: () => {
        if (this.activeState === "fear") {
          this.#playClip("Fear Idle", { loop: THREE.LoopRepeat, fade: 0.3 });
        }
      },
    });
  }

  reactReset() {
    this.activeState = "oneshot";
    const clip = this.#pickFromPool("LANDING");
    this.#playClip(clip, {
      loop: THREE.LoopOnce,
      fade: 0.18,
      onFinish: () => this.reactIdle(),
    });
  }

  reactValidEdit() {
    if (this.activeState === "fear") {
      this.reactIdle();
    }
  }

  /**
   * Direct trigger called by the Emote Bar buttons in the mascot card.
   * @param {keyof typeof SPONGEBOB_ANIMS} category
   */
  playEmoteCategory(category) {
    if (!this.isReady) return;
    const pool = SPONGEBOB_ANIMS[category];
    if (!pool || pool.length === 0) return;

    const clip = this.#pickFromPool(category);
    const loopingCategories = new Set(["WALK", "RUN", "FEAR", "VICTORY"]);
    if (loopingCategories.has(category)) {
      this.activeState = category.toLowerCase();
      this.#playClip(clip, { loop: THREE.LoopRepeat, fade: 0.22 });
    } else if (category === "IDLE") {
      this.activeState = "idle";
      this.#playClip(clip, {
        loop: THREE.LoopOnce,
        fade: 0.25,
        onFinish: () => {
          if (this.activeState === "idle") this.reactIdle();
        },
      });
    } else {
      this.activeState = "oneshot";
      this.#playClip(clip, {
        loop: THREE.LoopOnce,
        fade: 0.15,
        onFinish: () => this.reactIdle(),
      });
    }
  }

  // --------------------------------------------------------------------------
  // Internal Three.js Setup & Normalization
  // --------------------------------------------------------------------------

  #setupScene() {
    const width = this.viewportEl.clientWidth || 360;
    const height = this.viewportEl.clientHeight || 290;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    this.camera.position.set(0.08, 1.48, 4.45);
    this.camera.lookAt(0, 1.12, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.viewportEl.appendChild(this.renderer.domElement);

    // Bright Bikini Bottom lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdbfbff, 0xe8cb7d, 1.5);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8e6, 1.9);
    keyLight.position.set(3.2, 5.2, 4.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.near = 1.5;
    keyLight.shadow.camera.far = 11.5;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.6;
    keyLight.shadow.camera.bottom = -0.3;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x4ad4ff, 0.95);
    rimLight.position.set(-3.4, 2.2, -2.8);
    this.scene.add(rimLight);

    // Sandy Reef Pedestal
    const sandMat = new THREE.MeshStandardMaterial({
      color: 0xf0d992,
      roughness: 0.92,
      metalness: 0.02,
    });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.24, 0.09, 44), sandMat);
    pedestal.position.y = -0.045;
    pedestal.receiveShadow = true;
    this.scene.add(pedestal);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x9ef0ff,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.36, 44), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    this.scene.add(ring);

    // Instanced 3D floating bubbles (single GPU draw call)
    const bubbleCount = 10;
    const bubbleGeo = new THREE.SphereGeometry(0.055, 12, 12);
    const bubbleMat = new THREE.MeshStandardMaterial({
      color: 0xdff9ff,
      transparent: true,
      opacity: 0.48,
      roughness: 0.1,
      metalness: 0.15,
    });
    this.bubbleInstanced = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
    this.bubbleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bubbleInstanced.frustumCulled = false;
    this.bubbleData = [];
    for (let i = 0; i < bubbleCount; i += 1) {
      const scale = 0.55 + Math.random() * 1.1;
      const x = (Math.random() - 0.5) * 3.8;
      const y = Math.random() * 2.8;
      const z = -0.8 - Math.random() * 1.6;
      this.bubbleData.push({
        speed: 0.28 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
        baseX: x,
        y,
        z,
        scale,
      });
      this._bubbleDummy.position.set(x, y, z);
      this._bubbleDummy.scale.setScalar(scale);
      this._bubbleDummy.updateMatrix();
      this.bubbleInstanced.setMatrixAt(i, this._bubbleDummy.matrix);
    }
    this.bubbleInstanced.instanceMatrix.needsUpdate = true;
    this.scene.add(this.bubbleInstanced);

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);

    this.resizeObserver = new ResizeObserver(() => {
      if (this._resizeRafId !== null) return;
      this._resizeRafId = window.requestAnimationFrame(() => {
        this._resizeRafId = null;
        this.#handleResize();
      });
    });
    this.resizeObserver.observe(this.viewportEl);
  }

  async #loadModel() {
    const loader = new GLTFLoader();
    const gltf = await new Promise((resolve, reject) => {
      loader.load(
        MODEL_URL,
        resolve,
        (xhr) => {
          if (xhr.lengthComputable && this.loaderTextEl) {
            const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
            this.loaderTextEl.textContent = `Loading SpongeBob 3D... ${pct}%`;
          }
        },
        reject
      );
    });

    this.modelRoot = gltf.scene;
    this.pivot.add(this.modelRoot);

    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.modelRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          if (mat.map) mat.map.anisotropy = maxAniso;
          if (mat.normalMap) mat.normalMap.anisotropy = maxAniso;
        }
      }
    });

    // Register all 33 animations keyed by short name
    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    this.mixer.addEventListener("finished", () => {
      const next = this.onClipFinishNext;
      this.onClipFinishNext = null;
      if (typeof next === "function") {
        next();
      }
    });

    for (const clip of gltf.animations) {
      const shortName = clip.name.startsWith(ANIM_PREFIX)
        ? clip.name.slice(ANIM_PREFIX.length)
        : clip.name;
      const action = this.mixer.clipAction(clip);
      this.actions.set(shortName, action);
    }

    // Apply initial pose before computing bounds so skinned FBX transforms normalize accurately
    const initialAction = this.actions.get("Idle 1") || this.actions.values().next().value;
    if (initialAction) {
      initialAction.play();
      this.mixer.update(0.02);
      this.currentAction = initialAction;
    }

    this.modelRoot.updateMatrixWorld(true);
    this.modelRoot.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton) {
        obj.skeleton.update();
      }
    });

    const box = new THREE.Box3().setFromObject(this.modelRoot);
    const size = box.getSize(new THREE.Vector3());
    const targetHeight = 2.22;
    const safeHeight = size.y > 0.001 && Number.isFinite(size.y) ? size.y : 1;
    const scaleFactor = targetHeight / safeHeight;
    this.modelRoot.scale.multiplyScalar(scaleFactor);

    this.modelRoot.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(this.modelRoot);
    const center = scaledBox.getCenter(new THREE.Vector3());

    this.modelRoot.position.x -= center.x;
    this.modelRoot.position.z -= center.z;
    this.modelRoot.position.y -= scaledBox.min.y;

    this.renderer.compile(this.scene, this.camera);
  }

  #categoryForClip(shortName) {
    if (shortName.startsWith("Idle")) return "IDLE";
    if (shortName === "Walk") return "WALK";
    if (shortName === "Run") return "RUN";
    if (shortName.startsWith("Jump") || shortName.startsWith("Landing")) return "JUMP";
    if (shortName.startsWith("Throw")) return "THROW";
    if (shortName.startsWith("Fear")) return "FEAR";
    if (shortName.startsWith("Hit")) return "HIT";
    if (shortName.startsWith("Death")) return "DEATH";
    if (shortName === "Victory") return "VICTORY";
    return "IDLE";
  }

  #playClip(shortName, { loop = THREE.LoopRepeat, fade = 0.25, timeScale = 1.0, onFinish = null } = {}) {
    if (!this.mixer || !this.actions.size) return;

    const nextAction = this.actions.get(shortName) || this.actions.get("Idle 1");
    if (!nextAction) return;

    this.onClipFinishNext = onFinish;
    this.currentClipName = shortName;
    if (typeof this.onCategoryChange === "function") {
      this.onCategoryChange(this.#categoryForClip(shortName));
    }

    nextAction.enabled = true;
    nextAction.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    nextAction.clampWhenFinished = loop === THREE.LoopOnce;
    nextAction.timeScale = timeScale;
    nextAction.reset();

    if (this.currentAction && this.currentAction !== nextAction) {
      nextAction.play();
      this.currentAction.crossFadeTo(nextAction, fade, true);
    } else {
      nextAction.play();
    }

    this.currentAction = nextAction;
  }

  #pickFromPool(poolKey) {
    const pool = SPONGEBOB_ANIMS[poolKey] || SPONGEBOB_ANIMS.IDLE;
    if (pool.length === 1) return pool[0];

    const last = this.lastPoolPick.get(poolKey);
    const candidates = pool.filter((item) => item !== last);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    this.lastPoolPick.set(poolKey, chosen);
    return chosen;
  }

  #pickLine(category) {
    const list = MASCOT_LINES[category];
    if (!list || list.length === 0) return "";
    return list[Math.floor(Math.random() * list.length)];
  }

  #bindPointerEvents() {
    this.viewportEl.addEventListener("pointerdown", (e) => {
      this.isDragging = true;
      this.dragMoved = 0;
      this.lastPointerX = e.clientX;
      this.viewportEl.classList.add("has-interacted");
      this.viewportEl.setPointerCapture?.(e.pointerId);
    });

    this.viewportEl.addEventListener("pointermove", (e) => {
      if (!this.isDragging || !this.pivot) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.dragMoved += Math.abs(dx);
      const deltaAngle = dx * 0.014;
      this.pivot.rotation.y += deltaAngle;
      this.spinVelocity = deltaAngle;
    });

    const endDrag = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.viewportEl.releasePointerCapture?.(e.pointerId);
      if (this.dragMoved < 6) {
        this.#handlePoke(e);
      }
    };

    this.viewportEl.addEventListener("pointerup", endDrag);
    this.viewportEl.addEventListener("pointercancel", endDrag);
  }

  #handlePoke(event) {
    if (!this.isReady || !this.modelRoot || !this.camera) return;

    const rect = this.viewportEl.getBoundingClientRect();
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const hits = this.raycaster.intersectObject(this.modelRoot, true);
    if (hits.length === 0) return;

    this.pokeCount += 1;
    window.clearTimeout(this.pokeResetTimer);
    this.pokeResetTimer = window.setTimeout(() => {
      this.pokeCount = 0;
    }, 2200);

    if (this.pokeCount >= 4) {
      this.say("Ow! Easy on the poking, Squidward!");
      this.playEmoteCategory("HIT");
      return;
    }

    this.say(this.#pickLine("poke"));
    const funOrder = ["JUMP", "THROW", "VICTORY"];
    const picked = funOrder[(this.pokeCount - 1) % funOrder.length];
    if (picked === "VICTORY") {
      this.activeState = "oneshot";
      this.#playClip("Victory", {
        loop: THREE.LoopOnce,
        fade: 0.2,
        onFinish: () => this.reactIdle(),
      });
    } else {
      this.playEmoteCategory(picked);
    }
  }

  #handleResize() {
    if (!this.renderer || !this.camera) return;
    const width = this.viewportEl.clientWidth;
    const height = this.viewportEl.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  #startRenderLoop() {
    const scheduleTick = () => {
      if (this.rafId !== null || this._isPageHidden) return;
      this.rafId = window.requestAnimationFrame(tick);
    };

    const tick = () => {
      this.rafId = null;
      if (this._isPageHidden) return;
      this.rafId = window.requestAnimationFrame(tick);

      const dt = Math.min(this.clock.getDelta(), 0.08);
      const elapsed = this.clock.elapsedTime;

      if (this.mixer) {
        this.mixer.update(dt);
      }

      if (this.pivot && !this.isDragging) {
        if (Math.abs(this.spinVelocity) > 0.0004) {
          this.pivot.rotation.y += this.spinVelocity;
          this.spinVelocity *= 0.92;
        } else if (this.activeState === "idle") {
          // Gentle underwater bobble rotation when untouched
          this.pivot.rotation.y *= 0.985;
        }
      }

      if (this.bubbleInstanced && this.bubbleData.length > 0) {
        const dummy = this._bubbleDummy;
        for (let i = 0; i < this.bubbleData.length; i += 1) {
          const b = this.bubbleData[i];
          b.y += b.speed * dt;
          if (b.y > 3.1) b.y = -0.3;
          const x = b.baseX + Math.sin(elapsed * 1.4 + b.phase) * 0.09;
          dummy.position.set(x, b.y, b.z);
          dummy.scale.setScalar(b.scale);
          dummy.updateMatrix();
          this.bubbleInstanced.setMatrixAt(i, dummy.matrix);
        }
        this.bubbleInstanced.instanceMatrix.needsUpdate = true;
      }

      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    };

    if (typeof document !== "undefined" && !this._onVisibilityChange) {
      this._onVisibilityChange = () => {
        this._isPageHidden = document.hidden;
        if (this._isPageHidden) {
          if (this.rafId !== null) {
            window.cancelAnimationFrame(this.rafId);
            this.rafId = null;
          }
        } else {
          this.clock.getDelta();
          scheduleTick();
        }
      };
      document.addEventListener("visibilitychange", this._onVisibilityChange);
    }

    scheduleTick();
  }

  dispose() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._resizeRafId !== null) {
      window.cancelAnimationFrame(this._resizeRafId);
      this._resizeRafId = null;
    }
    if (this._onVisibilityChange && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}

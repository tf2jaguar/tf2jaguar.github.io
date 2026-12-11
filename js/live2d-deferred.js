/**
 * Live2D 看板娘延迟加载脚本
 *
 * 目标：首屏完全不请求 L2Dwidget.min.js 与模型文件，不阻塞 FCP/LCP。
 * 加载时机（三选一，谁先到用谁）：
 *   1. window.load 之后的 requestIdleCallback（最多等 5s）
 *   2. 用户首次 pointerdown / keydown / scroll / touchstart
 * 配置由 body-end.njk 注入到 window.__L2D_CFG__。
 */
(function () {
  'use strict';

  var cfg = window.__L2D_CFG__;
  if (!cfg || !cfg.scriptUrl) {
    return;
  }

  var MOBILE_MAX_WIDTH = 767; // 与 NexT 的移动端断点一致
  var state = 'idle'; // idle | loading | done | failed
  var triggersBound = false;

  function isMobileViewport() {
    if (window.matchMedia) {
      return window.matchMedia('(max-width: ' + MOBILE_MAX_WIDTH + 'px)').matches;
    }
    return window.innerWidth <= MOBILE_MAX_WIDTH;
  }

  // 配置里明确关闭移动端时直接不加载（以配置为准，不硬编码）
  function blockedByMobileConfig() {
    return !!(cfg.mobile && cfg.mobile.show === false && isMobileViewport());
  }

  function initWidget() {
    if (!window.L2Dwidget || typeof window.L2Dwidget.init !== 'function') {
      return;
    }
    window.L2Dwidget.init({
      log: cfg.log,
      model: cfg.model,
      display: cfg.display,
      mobile: cfg.mobile,
      react: cfg.react,
      pluginRootPath: 'live2dw/',
      pluginJsPath: 'lib/',
      pluginModelPath: 'assets/'
    });
  }

  function injectScript() {
    var script = document.createElement('script');
    script.async = true;
    script.src = cfg.scriptUrl;
    script.onload = function () {
      state = 'done';
      try {
        initWidget();
      } catch (err) {
        // 初始化失败只提示，绝不向上抛错、不影响页面其它逻辑
        console.warn('[live2d] init failed:', err);
      }
    };
    script.onerror = function () {
      state = 'failed';
      console.warn('[live2d] failed to load script:', cfg.scriptUrl);
    };
    document.head.appendChild(script);
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      load();
    }
  }

  function load() {
    if (state !== 'idle') {
      return; // 幂等：加载中 / 已完成 / 已失败都不再重复
    }
    if (blockedByMobileConfig()) {
      state = 'done'; // 按配置视为无需加载
      return;
    }
    // 页面在后台时延后，等可见后再加载
    if (document.visibilityState === 'hidden') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      return;
    }
    state = 'loading';
    injectScript();
  }

  function cleanupTriggers() {
    document.removeEventListener('pointerdown', onFirstInteraction, true);
    document.removeEventListener('keydown', onFirstInteraction, true);
    window.removeEventListener('scroll', onFirstInteraction, true);
    document.removeEventListener('touchstart', onFirstInteraction, true);
  }

  function onFirstInteraction() {
    cleanupTriggers();
    load();
  }

  function bindInteractionTriggers() {
    if (triggersBound) {
      return;
    }
    triggersBound = true;
    document.addEventListener('pointerdown', onFirstInteraction, { capture: true, passive: true });
    document.addEventListener('keydown', onFirstInteraction, { capture: true });
    window.addEventListener('scroll', onFirstInteraction, { capture: true, passive: true });
    document.addEventListener('touchstart', onFirstInteraction, { capture: true, passive: true });
  }

  // 在空闲时加载；不支持 requestIdleCallback 则兜底 5s 后加载
  function scheduleIdleLoad() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(load, { timeout: 5000 });
    } else {
      window.setTimeout(load, 5000);
    }
  }

  // 关键：不能只依赖 window.load —— 站内有第三方资源（统计/广告/CDN）可能长时间不返回，
  // load 事件会被无限推迟，导致看板娘永远不出现。
  // 因此以「DOM 就绪 + 5s 兜底」为基准，load 只作为可以更早触发的信号。
  var FALLBACK_MS = 5000;
  var idleScheduled = false;

  function scheduleOnce() {
    if (idleScheduled) {
      return;
    }
    idleScheduled = true;
    scheduleIdleLoad();
  }

  if (document.readyState === 'complete') {
    scheduleOnce();
  } else if (document.readyState === 'interactive') {
    // DOM 已就绪，直接开始倒计时；同时如果 load 更早到达也没关系（幂等）
    scheduleOnce();
  } else {
    // 仍在解析阶段：DOMContentLoaded 之后开始倒计时
    document.addEventListener('DOMContentLoaded', scheduleOnce, { once: true });
  }

  // 无论上面走到哪一步，都用绝对时间来兜底，避免任何事件缺失导致永不加载
  window.setTimeout(load, FALLBACK_MS);

  bindInteractionTriggers();
})();

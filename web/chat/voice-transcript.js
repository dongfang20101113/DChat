/* Received voice notes: use the browser's local speech engine when available.
 * A remote browser speech service is used only after a separate, explicit click. */
(() => {
  'use strict';
  const waiting = new Map();
  let closeActiveMenu = null;
  document.addEventListener('click', (event) => {
    if (closeActiveMenu) closeActiveMenu(event.target);
  });

  function onFile(id) {
    const pending = waiting.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    waiting.delete(id);
    pending.resolve();
  }

  function onError(text) {
    const message = String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
    const match = /(?:下载超时|附件下载失败)[:：]\s*([A-Za-z0-9_-]+)/.exec(message);
    const id = match ? match[1] :
      (waiting.size === 1 && /^(?:下载失败|无法安全地提供附件下载)/.test(message)
        ? waiting.keys().next().value : '');
    if (!id || !waiting.has(id)) return false;
    const pending = waiting.get(id);
    clearTimeout(pending.timer);
    waiting.delete(id);
    pending.reject(new Error(message));
    return true;
  }

  function onDisconnect() {
    for (const [id, pending] of waiting) {
      clearTimeout(pending.timer);
      pending.reject(new Error('连接中断，请重试'));
      waiting.delete(id);
    }
  }

  function waitForTicket(id, hasTicket, requestTicket) {
    if (hasTicket()) return Promise.resolve();
    if (waiting.has(id)) return waiting.get(id).promise;
    if (!requestTicket()) return Promise.reject(new Error('连接不可用，请稍后重试'));
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error('获取语音超时，请重试'));
    }, 65000);
    waiting.set(id, {promise, resolve, reject, timer});
    return promise;
  }

  async function localSpeechReady(Speech, lang, update) {
    if (typeof Speech.available !== 'function') return false;
    let timer;
    try {
      return await Promise.race([(async () => {
        let state = await Speech.available({langs:[lang], processLocally:true});
        if (state === 'downloadable' && typeof Speech.install === 'function') {
          update('正在准备本地语音识别…');
          const installed = await Speech.install({langs:[lang], processLocally:true});
          if (installed) state = await Speech.available({langs:[lang], processLocally:true});
        }
        return state === 'available' || state === 'installed';
      })(), new Promise(resolve => { timer = setTimeout(() => resolve(false), 45000); })]);
    } catch (_) { return false; }
    finally { clearTimeout(timer); }
  }

  async function recognize(blob, Speech, lang, local, update, context) {
    let stream, timer, recognition, source;
    try {
      // Decode the WAV in the browser and feed a silent MediaStreamTrack to speech
      // recognition. BufferSource avoids autoplay blocking after an async download.
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      source = context.createBufferSource();
      source.buffer = buffer;
      const destination = context.createMediaStreamDestination();
      source.connect(destination);
      stream = destination.stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('无法获取语音轨道');
      recognition = new Speech();
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.processLocally = local;
      return await new Promise((resolve, reject) => {
        let done = false;
        let flushTimer;
        let finalText = '';
        const finish = (error) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          clearTimeout(flushTimer);
          if (error) reject(error);
          else resolve(finalText.trim());
        };
        recognition.onresult = (event) => {
          let interim = '';
          finalText = '';
          for (let i = 0; i < event.results.length; i++) {
            const part = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) finalText += part;
            else interim += part;
          }
          update((finalText + interim).trim());
        };
        recognition.onerror = (event) => finish(new Error(
          event.error === 'not-allowed' ? '浏览器拒绝了语音识别权限' :
          event.error === 'language-not-supported' ? '浏览器尚未安装该语言的识别包' :
          '语音识别失败（' + (event.error || '未知错误') + '）'));
        recognition.onend = () => finish();
        source.onended = () => {
          if (done) return;
          // Let the engine flush the last words before stopping.
          flushTimer = setTimeout(() => { try { recognition.stop(); } catch (_) {} }, 700);
        };
        timer = setTimeout(() => {
          try { recognition.stop(); } catch (_) {}
          finish(new Error('语音识别超时'));
        }, Math.min(120000, Math.max(15000, buffer.duration * 1000 + 10000)));
        try {
          recognition.start(track);
          source.start();
        } catch (_) {
          finish(new Error('此浏览器不支持从语音消息转文字'));
        }
      });
    } finally {
      if (source) { try { source.stop(); } catch (_) {} }
      if (stream) stream.getTracks().forEach(track => track.stop());
    }
  }

  function attach({id, card, body, hasTicket, requestTicket, getAudio}) {
    const menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.className = 'voice-menu-button';
    menuButton.textContent = '⋯';
    menuButton.setAttribute('aria-label', '语音消息操作');
    menuButton.setAttribute('aria-haspopup', 'menu');
    menuButton.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.className = 'voice-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const transcribeButton = document.createElement('button');
    transcribeButton.type = 'button';
    transcribeButton.setAttribute('role', 'menuitem');
    transcribeButton.textContent = '转文字';
    menu.appendChild(transcribeButton);
    const result = document.createElement('div');
    result.className = 'voice-transcript';
    result.setAttribute('role', 'status');
    result.hidden = true;
    const consent = document.createElement('button');
    consent.type = 'button';
    consent.className = 'voice-cloud-consent';
    consent.textContent = '允许浏览器语音服务识别此条语音';
    consent.hidden = true;
    body.appendChild(menuButton);
    body.appendChild(menu);
    body.appendChild(result);
    body.appendChild(consent);
    let busy = false;
    function toggleMenu(open) {
      if (open && closeActiveMenu) closeActiveMenu(null);
      menu.hidden = !open;
      menuButton.setAttribute('aria-expanded', String(open));
      closeActiveMenu = open ? (target) => {
        if (!menu.contains(target) && target !== menuButton) toggleMenu(false);
      } : null;
      if (open) transcribeButton.focus();
    }
    card.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      toggleMenu(true);
    });
    menuButton.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu(menu.hidden);
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { toggleMenu(false); menuButton.focus(); }
    });
    async function run(remoteAllowed) {
      if (busy) return;
      busy = true;
      toggleMenu(false);
      consent.hidden = true;
      result.hidden = false;
      result.textContent = '正在准备语音…';
      let context;
      try {
        const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Speech) throw new Error('此浏览器暂不支持语音转文字');
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) throw new Error('此浏览器无法读取语音轨道');
        // Unlock Web Audio while this click still has user activation.
        context = new AudioContextClass();
        await context.resume();
        const lang = navigator.language || 'zh-CN';
        const local = await localSpeechReady(Speech, lang, (text) => { result.textContent = text; });
        if (!local && !remoteAllowed) {
          result.textContent = '本机语音识别不可用。浏览器语音服务可能会接收此条语音。';
          consent.hidden = false;
          return;
        }
        result.textContent = '正在识别…';
        await waitForTicket(id, hasTicket, requestTicket);
        const blob = await getAudio();
        const transcript = await recognize(blob, Speech, lang, local, (text) => {
          result.textContent = text || '正在识别…';
        }, context);
        result.textContent = transcript || '未识别到文字，可重试';
      } catch (error) {
        result.textContent = error.message || '转文字失败，请重试';
      } finally {
        if (context) await context.close().catch(() => {});
        busy = false;
      }
    }
    transcribeButton.addEventListener('click', () => run(false));
    consent.addEventListener('click', () => run(true));
  }

  window.DChatVoiceTranscript = {attach, onFile, onError, onDisconnect};
})();

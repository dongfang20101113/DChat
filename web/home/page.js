(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const idea = byId('idea'), form = byId('composer'), picker = byId('picker');
  const feedback = byId('feedback'), target = byId('target'), md = byId('markdown');
  const sample = byId('sample'), preview = byId('quickPreview');
  const render = window.DChatMarkdownRenderer();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const prompts = [
    '用一个生活中的例子，向我解释量子纠缠。',
    '写一个短篇故事的开头，场景是深夜的末班地铁。',
    '用 JavaScript 写一个防抖函数，并解释它的工作原理。',
    '帮我从成本、收益和风险三个角度分析这个想法：'
  ];
  let files = [], leaving = false;
  function show(text, host) {
    const fragment = document.createDocumentFragment();
    render(fragment, text || '输入 Markdown 后，这里会显示预览。');
    host.replaceChildren(fragment);
  }
  function refresh() {
    idea.style.height = 'auto';
    idea.style.height = Math.min(180, idea.scrollHeight + 2) + 'px';
    if (!preview.hidden) show(idea.value, preview);
    feedback.textContent = '';
  }
  function focusIdea() {
    idea.focus({preventScroll:true});
    form.scrollIntoView({block:'nearest',behavior:reduced.matches ? 'instant' : 'smooth'});
  }
  function setMarkdown(enabled) {
    md.setAttribute('aria-pressed', String(enabled));
    preview.hidden = !enabled;
    refresh();
  }
  function syncTarget() {
    const ai = target.value === 'ai';
    byId('targetName').textContent = ai ? '群聊 AI' : '普通消息';
    byId('audience').textContent = ai
      ? '进入公开大厅后确认发送 · 仅获授权的账号可收到 AI 回复'
      : '进入公开大厅后确认发送 · 群成员可见';
  }
  function displayFiles() {
    byId('files').replaceChildren(...files.map((file, i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = file.name + '  ×';
      button.setAttribute('aria-label', '移除 ' + file.name);
      button.onclick = () => {files.splice(i,1); displayFiles();};
      return button;
    }));
  }
  function addFiles(list) {
    const limit = Number(form.dataset.limit);
    feedback.textContent = '';
    for (const f of list) {
      if (!f.size || f.size > limit * 1024 * 1024) {
        feedback.textContent = '请选择非空文件，每个文件最大 ' + limit + ' MB。';
      } else files.push(f);
    }
    displayFiles();
  }
  // History state is structured-cloned by the browser, including File handles.
  // Consume it once on /chat. Nothing is uploaded or put in the URL.
  function enter(text, markdown) {
    if (leaving) return;
    if (/^\s*\/(cp|changepassword|login|register)\b/i.test(text)) {
      feedback.textContent = '请在工作台的账号设置中操作，请勿在此输入密码。'; return;
    }
    try {
      history.pushState({homeDraft:{text, markdown, files,
        ai:target.value === 'ai' && !!text.trim(), time:Date.now()}}, '', '/chat');
    } catch (_) {
      feedback.textContent = '浏览器无法暂存内容，请减少附件后重试。';
      return;
    }
    leaving = true;
    document.body.classList.add('leaving');
    setTimeout(() => location.reload(), reduced.matches ? 0 : 150);
  }
  function submit() {
    if (!idea.value.trim() && !files.length) {focusIdea(); return;}
    enter(idea.value, !preview.hidden);
  }
  form.onsubmit = e => {e.preventDefault(); submit();};
  idea.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey &&
        (preview.hidden || e.ctrlKey || e.metaKey)) {e.preventDefault(); submit();}
  };
  idea.oninput = refresh;
  byId('attach').onclick = () => picker.click();
  picker.onchange = () => {addFiles(picker.files); picker.value = '';};
  form.ondragover = e => {if (e.dataTransfer.types.includes('Files')) e.preventDefault();};
  form.ondrop = e => {
    if (e.dataTransfer.files.length) {e.preventDefault(); addFiles(e.dataTransfer.files);}
  };
  idea.onpaste = e => {
    if (e.clipboardData.files.length) {e.preventDefault(); addFiles(e.clipboardData.files);}
  };
  md.onclick = () => {setMarkdown(preview.hidden); focusIdea();};
  target.onchange = syncTarget;
  byId('explore').onclick = e => {e.preventDefault(); focusIdea();};
  document.querySelectorAll('[data-prompt]').forEach(button => {
    button.onclick = () => {
      const prompt = prompts[button.dataset.prompt];
      if (!idea.value || prompts.includes(idea.value)) idea.value = prompt;
      else idea.setRangeText(prompt, idea.selectionStart, idea.selectionEnd, 'end');
      refresh(); focusIdea();
    };
  });
  byId('ask').onclick = () => {
    target.value = 'ai'; syncTarget(); focusIdea();
  };
  document.querySelectorAll('[data-start],#loginLink').forEach(a => {
    a.onclick = e => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (idea.value.trim() || files.length)) {
        e.preventDefault(); submit();
      }
    };
  });
  sample.oninput = () => show(sample.value, byId('result'));
  sample.oninput();
  byId('useSample').onclick = () => {
    if (!sample.value.trim()) {sample.focus(); return;}
    if (idea.value && idea.value !== sample.value) idea.value += '\n\n' + sample.value;
    else idea.value = sample.value;
    setMarkdown(true); focusIdea();
  };
  const menu = byId('menu'), bar = byId('topbar'), theme = byId('theme');
  function toggleMenu(open) {
    menu.setAttribute('aria-expanded',String(open)); bar.classList.toggle('open',open);
    if (open) byId('nav').querySelector('a').focus({preventScroll:true});
  }
  bar.addEventListener('focusout', e => {
    if (e.relatedTarget && !bar.contains(e.relatedTarget)) toggleMenu(false);
  });
  menu.onclick = () => toggleMenu(!bar.classList.contains('open'));
  document.addEventListener('click', e => {if (!menu.contains(e.target)) toggleMenu(false);});
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && bar.classList.contains('open')) {toggleMenu(false);menu.focus();}
  });
  function syncTheme() {
    let mode;
    try {mode = localStorage.getItem('dchat_theme');} catch (_) {}
    document.querySelectorAll('[data-mode]').forEach(b =>
      b.setAttribute('aria-pressed',String((mode || 'dark') === b.dataset.mode)));
    theme.title = document.documentElement.dataset.theme === 'dark' ? '切换至浅色' : '切换至深色';
    theme.setAttribute('aria-label',theme.title);
  }
  function changeTheme(mode) {
    try {localStorage.setItem('dchat_theme',mode); DChatTheme.apply();}
    catch (_) {
      document.documentElement.dataset.theme = mode === 'system' ?
        (matchMedia('(prefers-color-scheme:light)').matches ? 'light' : 'dark') : mode;
      window.dispatchEvent(new CustomEvent('dchat-theme-applied'));
    }
  }
  theme.onclick = () => changeTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => changeTheme(b.dataset.mode));
  window.addEventListener('dchat-theme-applied',syncTheme);
  syncTheme();
  byId('privacy').onclick = () => byId('policy').showModal();
  const desk = document.querySelector('.desk');
  let frame;
  function onScroll() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      bar.classList.toggle('scrolled',scrollY > 16);
      const y = desk.getBoundingClientRect().top;
      if (y < innerHeight + 50 && y > -700)
        desk.style.setProperty('--drift', (reduced.matches ? 0 : (y - innerHeight * .35) * .022) + 'px');
    });
  }
  window.addEventListener('scroll',onScroll,{passive:true});
  reduced.addEventListener('change',onScroll);
  onScroll();
  if (!reduced.matches && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.remove('waiting'); observer.unobserve(entry.target);
      }
    },{rootMargin:'0px 0px 50px'});
    document.querySelectorAll('main > section:not(.hero)').forEach(section => {
      section.classList.add('reveal','waiting'); observer.observe(section);
    });
  }
  fetch('/download/manifest.json',{cache:'no-store'}).then(r => r.ok ? r.json() : null).then(info => {
    if (/^v\d+\.\d+\.\d+$/.test(info?.version)) byId('releaseText').textContent = '客户端 ' + info.version + ' 已发布';
  }).catch(() => {});
  DChatAuth.state().then(valid => {
    if (valid) byId('loginLink').textContent = '进入聊天';
  }).catch(() => {});
  window.addEventListener('popstate', () => {
    if (location.pathname === '/chat') location.reload();
  });
  window.addEventListener('pageshow', () => {
    leaving = false; document.body.classList.remove('leaving'); syncTarget(); refresh();
  });
})();

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.events = {};
    this.attrs = {};
    this.hidden = false;
    this.textContent = '';
  }
  appendChild(child) { this.children.push(child); child.parentNode = this; }
  addEventListener(name, fn) { this.events[name] = fn; }
  setAttribute(name, value) { this.attrs[name] = value; }
  contains(target) { return this === target || this.children.some(x => x.contains(target)); }
  focus() {}
  fire(name) { this.events[name]?.({preventDefault(){}, stopPropagation(){}, target:this}); }
}

let activeRecognizer;
let localState = 'installed';
class Recognition {
  static async available() { return localState; }
  constructor() { activeRecognizer = this; }
  start(track) { assert.equal(track.kind, 'audio'); }
  stop() {}
}
class AudioContext {
  async decodeAudioData() { return {duration:2}; }
  createBufferSource() { return {connect(){}, start() {
    activeRecognizer.onresult({results:[{0:{transcript:'你好，DChat'}, isFinal:true}]});
    activeRecognizer.onend();
  }, stop(){}}; }
  createMediaStreamDestination() {
    return {stream:{getAudioTracks:() => [{kind:'audio'}], getTracks:() => [{stop(){}}]}};
  }
  async resume() {}
  async close() {}
}

const document = {createElement:tag => new Element(tag), addEventListener(){}};
const window = {SpeechRecognition:Recognition, AudioContext};
const source = fs.readFileSync(path.join(__dirname, '../../web/chat/voice-transcript.js'), 'utf8');
vm.runInNewContext(source, {window, document, navigator:{language:'zh-CN'},
  setTimeout, clearTimeout});

async function check() {
  const body = new Element('div');
  const card = new Element('a');
  let requests = 0;
  window.DChatVoiceTranscript.attach({id:'F1', card, body,
    hasTicket:() => false, requestTicket:() => { requests++; return true; },
    getAudio:async () => ({arrayBuffer:async () => new ArrayBuffer(16)})});
  const [menuButton, menu, result, consent] = body.children;
  card.fire('contextmenu');
  assert.equal(menu.hidden, false);
  assert.equal(menuButton.attrs['aria-expanded'], 'true');
  menu.children[0].fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
  assert.equal(result.textContent, '正在识别…');
  window.DChatVoiceTranscript.onFile('F1');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.textContent, '你好，DChat');
  assert.equal(consent.hidden, true);

  // A browser service must never receive the recording without a second click.
  localState = 'unavailable';
  const remoteBody = new Element('div');
  window.DChatVoiceTranscript.attach({id:'F2', card:new Element('a'), body:remoteBody,
    hasTicket:() => true, requestTicket:() => { throw Error('unnecessary'); },
    getAudio:async () => ({arrayBuffer:async () => new ArrayBuffer(16)})});
  remoteBody.children[1].children[0].fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(remoteBody.children[3].hidden, false);
  assert.match(remoteBody.children[2].textContent, /可能会接收/);
  remoteBody.children[3].fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(activeRecognizer.processLocally, false);
  assert.equal(remoteBody.children[2].textContent, '你好，DChat');

  localState = 'installed';
  const failedBody = new Element('div');
  window.DChatVoiceTranscript.attach({id:'F3', card:new Element('a'), body:failedBody,
    hasTicket:() => false, requestTicket:() => true,
    getAudio:async () => { throw Error('should not fetch'); }});
  failedBody.children[1].children[0].fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(window.DChatVoiceTranscript.onError('下载超时：F3'), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failedBody.children[2].textContent, '下载超时：F3');
  console.log('voice transcript interaction: OK');
}
check().catch(error => { console.error(error); process.exitCode = 1; });

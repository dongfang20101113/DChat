const assert = require('node:assert/strict');
global.window = {};
require('../../web/chat/chat-color.js');
const {split, command, colors} = window.DChatColor;
const text = parts => parts.map(s => s.text).join('');
assert.equal(text(split('&A绿&&&#abcdef蓝')), '绿&蓝');
assert.equal(split('&A绿')[0].color,colors[10]);
assert.equal(split('&#ff8800橙')[0].color,'#ff8800');
const markup = '<gradient:#000000:#ffffff>中👩‍💻文</gradient>';
assert.deepEqual(split(markup).map(s => s.color),['#000000','#808080','#ffffff']);
assert.equal(text(split(markup)),'中👩‍💻文');
assert.equal(split('&a前'+markup+'后').at(-1).color,colors[10]);
assert.equal(split('<gradient:#123456:#fedcba:#abcdef>abc</gradient>')[1].color,'#fedcba');
assert.equal(text(split(markup,0)),'中👩‍💻文');
const long = '世'.repeat(2000);
const limited = split('<gradient:#abcdef:#010203>'+long+'</gradient>');
assert.equal(limited.length,64);
assert.equal(limited.at(-1).color,'#010203');
assert.equal(text(limited),long);
for (const bad of ['<gradient:#fff:#ffffff>a</gradient>', '<gradient:#123456:#ff0000>abc',
                   '<gradient:#ffaabb:#ffaa00>abc<img src=x></gradient>','<gradient:#aabbcc>x</gradient>']) {
  assert.equal(text(split(bad)),bad);
}
assert.deepEqual(command('/chatcolour gradient #001122 #abcdef 文字'),{
  action:'gradient',stops:['#001122','#abcdef'],text:'文字'});
assert.equal(command('/charcolor choose').action,'choose');
assert.equal(command('/chatcolor gradient #123 #FFF').action,'invalid');
assert.equal(command('/chatcolorize'),null);
assert.equal(command('普通消息 /chatcolor'),null);
console.log('ChatColor parsing, local commands, Unicode and gradient limits: OK');

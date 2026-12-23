const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('release checks, badge, reminder, failed requests and numeric versions', async () => {
  const data={}, alarms={}, handlers={};
  let badge, reply;
  const event = name => ({addListener(fn){handlers[name]=fn;}});
  const chrome={
    runtime:{getManifest:()=>({version:'1.2.0'}),getURL:x=>x,
      onInstalled:event('installed'),onStartup:event('startup'),onMessage:event('message')},
    storage:{local:{get:async()=>data,set:async obj=>Object.assign(data,obj)}},
    alarms:{get:key=>alarms[key],create:(key,val)=>alarms[key]=val,onAlarm:event('alarm')},
    action:{setBadgeBackgroundColor(){},setBadgeText:obj=>badge=obj.text}
  };
  const release=v=>({tag_name:'v'+v,body:'说明',assets:['install.cmd','Teambition.zip'].map(name=>({name,size:100}))});
  vm.runInNewContext(fs.readFileSync('popup.js','utf8'),{chrome,AbortSignal,fetch:async()=>({ok:true,json:async()=>reply})});
  reply=release('1.2.0');
  await handlers.installed();
  assert.equal(alarms['release-check'].periodInMinutes,360);
  assert.equal(badge,'');
  reply=release('1.10.0');
  await handlers.alarm({name:'release-check'});
  assert.equal(badge,'•');
  assert.equal(data.release.notes,'说明');
  await new Promise(resolve=>handlers.message({type:'LATER',latest:'1.10.0'},{url:'popup.html'},resolve));
  assert.equal(badge,'');
  assert.ok(alarms.remind.when > Date.now());
  reply=release('1.11.0');
  await handlers.alarm({name:'release-check'});
  assert.equal(badge,'•');
  for (reply of [{...release('2.0.0'),prerelease:true},release('1.3.0-rc'),{},null]) {
    await handlers.alarm({name:'release-check'});
    assert.equal(data.release.latest,'1.11.0');
    assert.ok(data.release.error);
  }
  reply=release('1.1.9');
  await handlers.alarm({name:'release-check'});
  assert.equal(badge,'');
});

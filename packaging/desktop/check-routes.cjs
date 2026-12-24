const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {localFile} = require('./app/routes.cjs');

test('screen and code are local while server traffic stays remote',()=>{
  const base='https://shop.example';
  const root=path.resolve('bundle');
  const get=(url,doc=false)=>localFile(root,base,new URL(url,base),'GET',doc);
  assert.equal(get('/pos',true),path.join(root,'index.html'));
  assert.equal(get('/assets/core.js'),path.join(root,'assets/core.js'));
  for (const url of ['/api/v1/orders','/socket.io/','/downloads/pkg','https://other.example/pos']) {
    assert.equal(get(url,true),null);
  }
  assert.throws(()=>get('/..%2fsecret'));
  assert.throws(()=>get('/..%5csecret'));
});
const lan = require('./app/lan.cjs');
test('reject mismatched local certificates and preserve normal checks elsewhere',()=>{
  const verify=lan.verifier({origin:'https://192.168.1.112:5443', fingerprint:'bad'});
  verify({hostname:'other.example'},v=>assert.equal(v,-3));
  verify({hostname:'192.168.1.112',certificate:{data:'invalid'}},v=>assert.equal(v,-2));
});

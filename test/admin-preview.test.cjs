const {test}=require('node:test');
const assert=require('node:assert/strict');
const {adminPreviewAllowed}=require('../dist/media/playback');
const now=new Date('2026-12-07T22:00:00Z');
const base={status:'PUBLISHED',publishAt:new Date(now-1000),expiresAt:new Date(+now+60000),channel:{enabled:true},media:{status:'READY',verifiedAt:now,providerAssetId:'asset'}};
test('admin preview allows ready active and scheduled stories',()=>{assert.equal(adminPreviewAllowed(base,now),true);assert.equal(adminPreviewAllowed({...base,publishAt:new Date(+now+1000)},now),true);});
test('admin preview excludes expired withdrawn archived and disabled stories',()=>{for(const r of [{...base,expiresAt:now},{...base,status:'WITHDRAWN'},{...base,status:'ARCHIVED'},{...base,channel:{enabled:false}}])assert.equal(adminPreviewAllowed(r,now),false);});
test('admin preview keeps verified draft support but rejects unverified media',()=>{assert.equal(adminPreviewAllowed({...base,status:'DRAFT',media:{...base.media,status:'PENDING'}},now),true);assert.equal(adminPreviewAllowed({...base,media:{...base.media,verifiedAt:null}},now),false);assert.equal(adminPreviewAllowed({...base,media:{...base.media,status:'PENDING'}},now),false);});

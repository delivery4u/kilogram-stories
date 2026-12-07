// Run from the repository root with Node 22. Explicit versions; no force fixes.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const assert=require('node:assert/strict');
assert.equal(process.versions.node.split('.')[0],'22','Use Node 22');
const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
const names=['@nestjs/common','@nestjs/core','@nestjs/platform-express'];
for(const name of names) assert.ok(['10.4.20','12.6.3'].includes(pkg.dependencies[name]),'Unexpected baseline: '+name);
const run=(args)=>execFileSync('npm',args,{stdio:'inherit'});
run(['install','--save-exact',...names.map(n=>n+'@12.6.3')]);
run(['ci','--no-audit','--no-fund']);
run(['run','prisma:validate']);
run(['run','typecheck']);
run(['run','build']);
run(['test']);
run(['audit','--omit=dev','--audit-level=low']);
run(['audit','--audit-level=low']);
console.log('Dependency upgrade and local static/unit acceptance PASS; HTTP smoke and CI still required.');

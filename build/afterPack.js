const fs=require('fs'),path=require('path');
exports.default=async c=>{for(const f of['dxcompiler.dll','dxil.dll'])fs.rmSync(path.join(c.appOutDir,f),{force:true})}; // WebGPU only, not used

const { execFileSync }=require("node:child_process");
const fs=require("node:fs");
const path=require("node:path");
const native=path.resolve(__dirname,"../native");
const csc=path.join(process.env.WINDIR||"C:\\Windows","Microsoft.NET","Framework64","v4.0.30319","csc.exe");
if(!fs.existsSync(csc))throw new Error("Windows .NET Framework C# compiler unavailable");
execFileSync(csc,["/nologo","/target:winexe","/platform:x64","/optimize+","/r:System.Web.Extensions.dll","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+path.join(native,"CrewDeckAppGuard.exe"),path.join(native,"CrewDeckAppGuard.cs")],{stdio:"inherit",windowsHide:true});

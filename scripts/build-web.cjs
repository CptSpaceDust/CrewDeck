// Run at app/ with the desktop source and installed packages. Only writes the staged website.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const app=path.resolve(__dirname,".."),site=path.resolve(app,".."),out=path.join(site,"crewdeck-app");
const vite=path.join(app,"node_modules","vite","bin","vite.js");
const r=spawnSync(process.execPath,[vite,"build","--config","vite.web.config.mjs","--mode","web"],{cwd:app,stdio:"inherit"});
if(r.status!==0)process.exit(r.status||1);
const file=path.join(out,"index.html"),raw=fs.readFileSync(file,"utf8");
if(!raw.includes("/crewdeck-app/assets/")||!raw.includes('id="root"'))throw Error("Unexpected website build output");
const html=raw.replace('<html lang="en">','<html lang="en" data-crewdeck-surface="web">').replace("<title>CrewDeck</title>","<title>CrewDeck Web</title>");
if(!html.includes('data-crewdeck-surface="web"'))throw Error("Web mode marker missing");
fs.writeFileSync(file,html);
fs.writeFileSync(path.join(site,"CrewDeck.html"),html);
console.log("CrewDeck web workspace built from the shared React renderer.");

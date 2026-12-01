// Optional development tool. The public viewer and the contribution check do not import it.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdtemp, mkdir, rename, rm } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const {values:args}=parseArgs({options:{
  help:{type:'boolean'}, playwright:{type:'string',default:'playwright'}, chromium:{type:'string'},
  'single-process':{type:'boolean'}, timeline:{type:'string'}, output:{type:'string'},
}});
if (args.help) {
  console.log('node tools/make-replay.mjs [--playwright MODULE] [--chromium EXECUTABLE] [--single-process] [--timeline FILE] [--output DIRECTORY]');
  process.exit(0);
}

const root=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(args.output ?? join(root,'shots'));
const prefix='/ramsey-atlas/';
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const server=createServer(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname.slice(prefix.length) || 'index.html';
  if (!req.url.startsWith(prefix) || !/^(?:index\.html|(?:src|graphs|thumbs)\/[\w.-]+)$/.test(path)) {
    res.writeHead(404).end(); return;
  }
  try { const bytes=await readFile(join(root,path)); res.writeHead(200,{'Content-Type':mime[extname(path)]}).end(bytes); }
  catch { res.writeHead(404).end(); }
});

const {chromium}=await import(args.playwright);
await mkdir(output,{recursive:true});
const temp=await mkdtemp(join(output,'.replay-'));
let browser;
try {
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+prefix;
  browser=await chromium.launch({headless:true,executablePath:args.chromium,
    args:args['single-process']?['--single-process','--in-process-gpu','--disable-gpu','--no-zygote']:[]});
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce',colorScheme:'light'});
  await page.route('https://**/*',async route=>{
    const req=route.request(), target=new URL(req.url());
    if (req.method()==='GET' && target.origin==='https://loopfunder.com' && target.pathname==='/api/desk' &&
        target.searchParams.get('action')==='timeline' && target.searchParams.get('project')==='ramsey-atlas') {
      if (!args.timeline) return route.continue();
      return route.fulfill({contentType:'application/json',body:await readFile(resolve(args.timeline),'utf8')});
    }
    return route.abort();
  });
  await page.goto(url+'?replay=1#drawers');
  await page.locator('#replay-panel[data-ready="true"]').waitFor();
  if (await page.locator('#atlas-message').isVisible()) throw Error('A published graphs/index.json is required for capture');
  const scrub=page.locator('#scrub'), max=Number(await scrub.getAttribute('max'));
  const duration=Math.min(40,max*.25), intervals=Math.min(max,Math.ceil(duration*24));
  // Fix the framing for all steps. The same scrubber drives manual and recorded replay.
  await page.addStyleTag({content:'.hero{display:none} #drawers{margin-top:18px} html{overflow-anchor:none}'});
  await page.evaluate(()=>window.scrollTo(0,0));
  const frames=[];
  for (let i=0;i<=intervals;i++) {
    const step=intervals ? Math.round(i*max/intervals) : 0;
    await scrub.evaluate((range,value)=>{
      range.value=value; range.dispatchEvent(new Event('input'));
    },String(step));
    await page.locator('#drawer-grid img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    const name=String(i).padStart(4,'0')+'.jpg';
    await page.screenshot({path:join(temp,name),type:'jpeg',quality:90});
    frames.push("file '"+name+"'",'duration '+(i===intervals?1.2:duration/intervals));
    if (i===intervals) frames.push("file '"+name+"'");
  }
  const manifest=join(temp,'frames.txt');
  await writeFile(manifest,frames.join('\n')+'\n');
  execFileSync('ffmpeg',['-loglevel','error','-f','concat','-i',manifest,'-r','24','-c:v','libvpx-vp9','-pix_fmt','yuv420p','-crf','32','-b:v','0',join(temp,'replay.webm')]);
  await rename(join(temp,String(intervals).padStart(4,'0')+'.jpg'),join(output,'atlas-history.jpg'));
  await rename(join(temp,'replay.webm'),join(output,'atlas-history.webm'));
  console.log('Captured '+max+' replay steps in '+basename(output)+'/atlas-history.webm and atlas-history.jpg');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(done=>server.close(done));
  await rm(temp,{recursive:true,force:true});
}

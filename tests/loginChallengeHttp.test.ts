import { expect, jest, test } from '@jest/globals';
import express from 'express';
import session from 'express-session';
import csrf from '@dr.pogodin/csurf';
import rateLimit from 'express-rate-limit';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { loginChallengeConfig, loginChallengeProtection } from '../src/middlewares/loginChallenge';

test('HTTP chain retains CSRF and applies rate limits before Siteverify and credentials', async () => {
  const fetcher=jest.fn<typeof fetch>().mockImplementation(async()=>new Response(JSON.stringify({success:true,hostname:'library.test',action:'login'})));
  const challenge=loginChallengeProtection(loginChallengeConfig({TURNSTILE_ENABLED:'1',TURNSTILE_SITE_KEY:'public',TURNSTILE_SECRET_KEY:'secret',TURNSTILE_HOSTNAMES:'library.test'}),fetcher);
  const app=express(),store=new session.MemoryStore();
  app.use(express.json());app.use(session({secret:'isolated-turnstile-http-test',resave:false,saveUninitialized:false,store}));
  app.use(csrf());
  app.get('/api/csrf-token',(req,res)=>res.json({csrfToken:req.csrfToken()}));
  app.get('/api/login-challenge',challenge.configuration);
  const credentials=jest.fn((_req:express.Request,res:express.Response)=>{res.sendStatus(401);});
  const limiter=rateLimit({windowMs:60_000,limit:2,standardHeaders:true,legacyHeaders:false});
  app.post('/api/login',limiter,challenge.verify,credentials);
  app.use((error:{status?:number},_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.sendStatus(error.status||500);});
  const server=createServer(app),listening=once(server,'listening');server.listen(0,'127.0.0.1');await listening;
  const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const config=await fetch(base+'/api/login-challenge');
    expect(config.headers.get('cache-control')).toContain('no-store');
    expect(await config.json()).toEqual({enabled:true,siteKey:'public'});
    const bootstrap=await fetch(base+'/api/csrf-token');
    const cookie=bootstrap.headers.get('set-cookie')!.split(';')[0];
    const token=(await bootstrap.json() as {csrfToken:string}).csrfToken;
    const post=(csrfToken:string,turnstileToken?:string)=>fetch(base+'/api/login',{
      method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrfToken},
      body:JSON.stringify({email:'test@example.test',password:'not-real',turnstileToken})
    });
    expect((await post('invalid','captcha')).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();expect(credentials).not.toHaveBeenCalled();
    expect((await post(token)).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();expect(credentials).not.toHaveBeenCalled();
    expect((await post(token,'captcha')).status).toBe(401);
    expect(fetcher).toHaveBeenCalledTimes(1);expect(credentials).toHaveBeenCalledTimes(1);
    expect((await post(token,'another-captcha')).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(1);expect(credentials).toHaveBeenCalledTimes(1);
  } finally {
    server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));store.clear();
    (limiter as unknown as {shutdown?:()=>void}).shutdown?.();
  }
});

import {randomBytes,createHash} from 'node:crypto';
export class Sessions{
 constructor({now=()=>Date.now()}={}){this.entries=new Map();this.now=now;}
 create(){for(const[id,s]of this.entries)if(s.expires<=this.now())this.entries.delete(id);const id=randomBytes(32).toString('hex');const value={id,expires:this.now()+86400000,token:null,state:null};this.entries.set(id,value);return value;}
 get(id){const s=this.entries.get(id);if(!s||s.expires<=this.now()){this.entries.delete(id);return null;}return s;}
 destroy(id){this.entries.delete(id);}
 // Gateway supplies the current user's token again on reload. Never key by name/user alone.
 fromGateway(token){const id='gateway:'+createHash('sha256').update(token).digest('hex');let s=this.get(id);if(!s){const fresh=this.create();this.entries.delete(fresh.id);s={...fresh,id,token,source:'gateway'};this.entries.set(id,s);}return s;}
}
export function cookieId(header=''){return header.split(';').map(x=>x.trim()).find(x=>x.startsWith('pulse_sid='))?.slice(10)??null;}
export function cookie(id,secure){return 'pulse_sid='+id+'; Path=/; HttpOnly; '+(secure?'Secure; SameSite=None':'SameSite=Lax')+'; Max-Age=86400';}

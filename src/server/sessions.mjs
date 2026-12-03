import {randomBytes} from 'node:crypto';
export class Sessions{
 constructor({now=()=>Date.now()}={}){this.entries=new Map();this.now=now;}
 create(){for(const[id,s]of this.entries)if(s.expires<=this.now())this.entries.delete(id);const id=randomBytes(32).toString('hex');const value={id,expires:this.now()+86400000,token:null,state:null};this.entries.set(id,value);return value;}
 get(id){const s=this.entries.get(id);if(!s||s.expires<=this.now()){this.entries.delete(id);return null;}return s;}
 destroy(id){this.entries.delete(id);}
}
export function cookieId(header=''){return header.split(';').map(x=>x.trim()).find(x=>x.startsWith('pulse_sid='))?.slice(10)??null;}
export function cookie(id,secure){return 'pulse_sid='+id+'; Path=/; HttpOnly; '+(secure?'Secure; SameSite=None':'SameSite=Lax')+'; Max-Age=86400';}

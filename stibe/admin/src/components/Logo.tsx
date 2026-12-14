export default function Logo({size=36,text=true}:{size?:number;text?:boolean}){
  return(<span className="inline-flex items-center gap-2.5"><img src="/icon.png" alt="Naume" width={size} height={size} className="rounded-[28%]"/>{text&&<span className="text-lg font-bold tracking-tight">Naume <span className="text-brand">CRM</span></span>}</span>);
}

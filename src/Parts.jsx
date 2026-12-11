import React, {useState} from 'react';

export function Parts({c,reference,evo,onSave}){
  const[p,setP]=useState(c.parts??{}),[e,setE]=useState(c.evoParts??{});
  const profile=Number.isInteger(c.raw.upgStar)?c.raw.upgStar:0;
  const epicSlots=(reference?.raw?.star_profiles?.[profile]?.epic)||(reference?.star_profiles?.[profile]?.epic)||null;
  const maxEpic=(reference?.raw?.star_profiles?.[reference?.max_stars??reference?.raw?.max_stars]?.epic)||null;
  return <article>
    <h2>{c.raw.car}</h2>
    {!evo&&(
      <p className="muted">
        Profile {profile} EIP slots (catalog): {epicSlots?['top_speed','acceleration','handling','nitro'].map(a=>`${a}=${Number.isInteger(epicSlots[a])?epicSlots[a]:'?'}`).join(', '):'unknown'}.
        {' '}Max-profile EIP totals: {maxEpic?['top_speed','acceleration','handling','nitro'].map(a=>`${a}=${Number.isInteger(maxEpic[a])?maxEpic[a]:'?'}`).join(', '):'unknown'}.
        {' '}Confirmed installed epics: {['top_speed','acceleration','handling','nitro'].map(a=>{const v=p[a]?.epic;return `${a}=${Number.isInteger(v)?v:'unknown'}`}).join(', ')}.
        Remaining exact requirements stay unknown until all stage/common/rare/epic counts are entered — effects are not invented.
      </p>
    )}
    {evo?['engine','transmission','nitro','nitro_gain','special_pack'].map(k=><label className="part" key={k}>{k}<input placeholder="Equipped component (unknown if blank)" value={e[k]??''} onChange={x=>setE({...e,[k]:x.target.value||null})}/></label>):['top_speed','acceleration','handling','nitro'].map(k=><div className="part" key={k}><strong>{k}</strong>{['stage','common','rare','epic'].map(f=><label key={f}>{f}{f==='epic'&&Number.isInteger(epicSlots?.[k])?<span className="muted"> / {epicSlots[k]} slots</span>:null}<input type="number" min="0" step="1" value={p[k]?.[f]??''} onChange={x=>setP({...p,[k]:{...p[k],[f]:x.target.value===''?null:Number(x.target.value)}})}/></label>)}</div>)}
    <button className="primary" onClick={()=>{if(Object.values(p).some(x=>Object.values(x).some(v=>v!==null&&(!Number.isInteger(v)||v<0)))){alert('Parts must be nonnegative integers');return}onSave(p,e)}}>Save configuration & mark stats stale</button>
  </article>;
}

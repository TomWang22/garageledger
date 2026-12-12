import React, {useState} from 'react';
import {epicSlotLabels, legacyEpicCapErrors} from './legacy-parts.js';

const ATTRS=['top_speed','acceleration','handling','nitro'];

export function Parts({c,reference,evo,onSave}){
  const[p,setP]=useState(c.parts??{}),[e,setE]=useState(c.evoParts??{});
  const profile=Number.isInteger(c.raw.upgStar)?c.raw.upgStar:0;
  const owned=c.raw.star;
  const maxStars=reference?.max_stars??reference?.raw?.max_stars;
  const profileSlots=reference?epicSlotLabels(reference,profile):null;
  const ownedSlots=reference?epicSlotLabels(reference,owned):null;
  const maxEpic=reference&&Number.isInteger(maxStars)?epicSlotLabels(reference,maxStars):null;
  return <article>
    <h2>{c.raw.car}</h2>
    {!evo&&(
      <p className="muted">
        Profile {profile} EIP slots (catalog): {profileSlots?ATTRS.map(a=>`${a}=${profileSlots[a]}`).join(', '):'unknown'}.
        {' '}Max-profile EIP totals: {maxEpic?ATTRS.map(a=>`${a}=${maxEpic[a]}`).join(', '):'unknown'}.
        {' '}Confirmed installed epics: {ATTRS.map(a=>{const v=p[a]?.epic;return `${a}=${Number.isInteger(v)?v:'unknown'}`}).join(', ')}.
        Remaining exact requirements stay unknown until all stage/common/rare/epic counts are entered — effects are not invented.
      </p>
    )}
    {evo?['engine','transmission','nitro','nitro_gain','special_pack'].map(k=><label className="part" key={k}>{k}<input placeholder="Equipped component (unknown if blank)" value={e[k]??''} onChange={x=>setE({...e,[k]:x.target.value||null})}/></label>):ATTRS.map(k=><div className="part" key={k}><strong>{k}</strong>{['stage','common','rare','epic'].map(f=><label key={f}>{f}{f==='epic'&&Number.isInteger(ownedSlots?.[k])?<span className="muted"> / {ownedSlots[k]} slots at {owned}★</span>:null}<input type="number" min="0" step="1" value={p[k]?.[f]??''} onChange={x=>setP({...p,[k]:{...p[k],[f]:x.target.value===''?null:Number(x.target.value)}})}/></label>)}</div>)}
    <button className="primary" onClick={()=>{
      if(Object.values(p).some(x=>Object.values(x).some(v=>v!==null&&(!Number.isInteger(v)||v<0)))){alert('Parts must be nonnegative integers');return}
      const capErrors=evo||!reference?[]:legacyEpicCapErrors(p,reference,owned);
      if(capErrors.length){alert(capErrors.map(x=>`${x.attribute} epic: ${x.message}`).join('\n'));return}
      onSave(p,e)}}>Save configuration & mark stats stale</button>
  </article>;
}

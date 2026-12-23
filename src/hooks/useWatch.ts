import { useEffect } from 'react'

// Keep the IndexedDB client off the search landing page until the first subscription.
export function useWatch(){
  useEffect(()=>{
    let disposed=false
    let stop:()=>void
    let loading=false
    const init=()=>{
      if(loading||stop||disposed)return
      try {if(!localStorage.getItem('ov:watch'))return} catch {return}
      loading=true
      void import('@/workbench/watchLocal').then(({startChecking})=>{
        if(!disposed)stop=startChecking()
      }).finally(()=>{loading=false})
    }
    init()
    window.addEventListener('storage',init)
    window.addEventListener('ov:watch',init)
    return ()=>{
      disposed=true;stop?.()
      window.removeEventListener('storage',init)
      window.removeEventListener('ov:watch',init)
    }
  },[])
}

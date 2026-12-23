import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { Download, Maximize, Minus, Plus } from 'lucide-react';
import { atlasBounds, atlasLayout, downloadAtlas, edgeTracks, palette, type AtlasMode, type Point } from './atlasLayout';
import { neighbor, type AtlasGraph, type AtlasNode } from './atlasModel';

interface CanvasProps {
  visible: AtlasGraph;
  groups: AtlasNode[][];
  mode: AtlasMode;
  seed: string;
  focus: string;
  edgeId: string;
  onNode: (id: string, expand?: boolean) => void;
  onEdge: (id: string) => void;
  clear: () => void;
  center?: {id: string};
}

type Pose = Point & {scale: number};
type Finger = Point & {id: string; moved: boolean};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const short = (v: string, size: number) => Array.from(v).length > size ? Array.from(v).slice(0,size).join('') + '…' : v;
function selectKey(e: KeyboardEvent, action: () => void) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  action();
}

function zoomAt(pose: Pose, point: Point, factor: number): Pose {
  const scale = Math.max(0.06, Math.min(5.5, pose.scale * factor));
  const adjust = (x: number, origin: number) => origin + (x - origin) * scale / pose.scale;
  return { scale, x: adjust(pose.x, point.x), y: adjust(pose.y, point.y) };
}

export default function AtlasCanvas({visible, groups, seed, mode, focus, edgeId, onNode, onEdge, clear, center}: CanvasProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({width: 820, height: 490});
  const [moved, setMoved] = useState(() => new Map<string, Point>());
  const [pose, setPose] = useState<Pose | null>(null);
  const fingers = useRef(new Map<number,Finger>());
  const preventClick = useRef(false);
  const prefix = useId().replace(/:/g, '');
  const layout = useMemo(() => atlasLayout(visible, mode, groups, seed, size.width / size.height), [visible, groups, mode, seed, size]);
  const positions = useMemo(() => {
    if (!moved.size) return layout;
    const map = new Map(layout);
    for (const [id, point] of moved) if (layout.has(id)) map.set(id, {...layout.get(id)!, ...point});
    return map;
  }, [layout, moved]);
  const tracks = useMemo(() => edgeTracks(visible.edges, positions), [visible.edges, positions]);
  const bounds = atlasBounds(positions);
  const fit = Math.min(1.53, (size.width - 20) / bounds.width, (size.height - 38) / bounds.height);
  const zoom = pose ?? {
    x: size.width/2 - (bounds.x + bounds.width/2) * fit,
    y: (size.height-16)/2 - (bounds.y + bounds.height/2) * fit,
    scale: fit,
  };
  const camera = useRef(zoom);
  useLayoutEffect(() => { camera.current = zoom; });

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect;
      if (width > 0 && height > 0) setSize(old => old.width === width && old.height === height ? old : {width,height});
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { setPose(null); setMoved(new Map()); }, [layout]);
  useLayoutEffect(() => {
    const dot = center && layout.get(center.id);
    if (!dot) return;
    const scale = Math.max(1, fit);
    setPose({ x:size.width/2 - dot.x * scale, y:size.height/2 - dot.y * scale, scale });
  }, [center, layout, size, fit]);

  useEffect(() => {
    const el = svg.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !el.closest('.atlas-stage')?.classList.contains('has-graph')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const point = { x:e.clientX - rect.left, y:e.clientY - rect.top };
      setPose(p => zoomAt(p || camera.current, point, 2 ** (-Math.min(180, Math.max(-180,e.deltaY)) / 440)));
    };
    el.addEventListener('wheel', wheel,{passive:false});
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || !positions.size) return;
    const target = e.target as SVGElement;
    target.setPointerCapture(e.pointerId);
    const node = target.closest<SVGGElement>('[data-atlas-node]');
    fingers.current.set(e.pointerId, { x:e.clientX, y:e.clientY, id:node?.dataset.atlasNode ?? '', moved:false });
    preventClick.current = fingers.current.size > 1;
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const f = fingers.current.get(e.pointerId);
    if (!f) return;
    const current = {x:e.clientX, y:e.clientY};
    if (!f.moved && distance(f,current) < 4) return;
    const other = [...fingers.current.values()].find(t => f !== t);
    preventClick.current = true;
    const dx = current.x - f.x;
    const dy = current.y - f.y;
    if (other) {
      const scale = distance(other,current) / Math.max(1,distance(other,f));
      const bounds = svg.current!.getBoundingClientRect();
      const pt = { x:other.x - bounds.left, y:other.y - bounds.top };
      setPose(p => zoomAt(p || camera.current, pt, scale));
    } else if (f.id && positions.has(f.id)) {
      const id = f.id;
      setPose(p => p || camera.current);
      const point = positions.get(id)!;
      setMoved(prev => {
        const saved = prev.get(id) || point;
        return new Map(prev).set(id,{x:saved.x + dx/zoom.scale, y:saved.y + dy/zoom.scale});
      });
    } else {
      setPose(p => {
        const pos = p || camera.current;
        return { ...pos, x:pos.x + dx, y:pos.y + dy };
      });
    }
    Object.assign(f, current, {moved:true});
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    fingers.current.delete(e.pointerId);
  }
  function reset() {
    setPose(null);
    setMoved(new Map());
  }

  function downloadSVG() {
    const clone = svg.current!.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('viewBox', [bounds.x,bounds.y,bounds.width,bounds.height].join(' '));
    clone.setAttribute('width', String(Math.round(bounds.width)));
    clone.setAttribute('height', String(Math.round(bounds.height)));
    clone.setAttribute('style','background:#09161e;font-family:system-ui,sans-serif');
    clone.querySelector('[data-atlas-layer]')?.removeAttribute('transform');
    clone.querySelectorAll('[role=button]').forEach(el => {
      for (const key of ['role','tabindex','data-atlas-node','aria-label','aria-pressed']) el.removeAttribute(key);
      el.setAttribute('opacity','1');
    });
    downloadAtlas(new XMLSerializer().serializeToString(clone), 'svg');
  }

  const selectedEdge = visible.edges.find(e => e.id === edgeId);
  const current = selectedEdge ? null : visible.nodes.get(focus);
  const neighbors = new Set(current?.edges.map(e => neighbor(e,current.id)));
  const highlighted = (id: string) => selectedEdge ? [selectedEdge.from, selectedEdge.to].includes(id) : current?.id === id || neighbors.has(id);
  const zoomButton = (factor: number) => setPose(zoomAt(zoom, {x:size.width/2,y:size.height/2}, factor));
  const markers = ['#6a96a6','#62f0d0'];
  const labels = new Set<string>();
  return <>
    <svg className="atlas-canvas" ref={svg} width="100%" height="100%" aria-label="知识图谱画布"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
      onClick={e => { if (!preventClick.current && e.target === svg.current) clear(); }}>
      <defs>
        {markers.map((color, i) => <marker id={prefix+'tip'+i} key={color} markerWidth="7" markerHeight="7"
          refX="6" refY="3" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 L6 3 L0 6 L1.5 3 Z" fill={color} />
        </marker>)}
        {palette.map((color,i) => <radialGradient key={color} id={prefix+'halo'+i}>
          <stop offset="0" stopColor={color} stopOpacity=".25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>)}
      </defs>
      <g data-atlas-layer="" transform={'translate('+zoom.x+' '+zoom.y+') scale('+zoom.scale+')'}>
        {tracks.map(({edge,d,x,y}) => {
          const active = selectedEdge ? selectedEdge.id === edge.id : current && (edge.from === current.id || edge.to === current.id);
          const muted = (selectedEdge || current) && !active;
          const title = visible.nodes.get(edge.from)?.name + ' · ' + edge.label + ' · ' + visible.nodes.get(edge.to)?.name;
          const color = active ? markers[1] : edge.co ? '#53717e' : edge.inferred ? '#c0a574' : markers[0];
          const selected = edgeId === edge.id;
          const show = selected || (!muted && !edge.co && ((active && tracks.length < 45) || tracks.length < 13 || mode === 'path' || zoom.scale > 1.6));
          return <g key={edge.id} aria-label={title} role="button" aria-pressed={selected} tabIndex={0}
            onClick={() => { if (!preventClick.current) onEdge(edge.id); }}
            onKeyDown={e => selectKey(e, () => onEdge(edge.id))} opacity={muted ? 0.18 : 1} className="atlas-line">
            <title>{title}</title>
            <path d={d} fill="none" stroke="transparent" strokeWidth={18} />
            <path d={d} fill="none" stroke={color} strokeWidth={active ? 2.3 : 1.4} strokeOpacity={active ? 1 : .74}
              strokeDasharray={edge.co ? '3 6' : edge.inferred ? '7 5' : undefined}
              markerEnd={edge.co ? undefined : 'url(#'+prefix+'tip'+Number(!!active)+')'} />
            {show && <text x={x} y={y+4} fontSize={Math.max(12, Math.min(15, 11 / zoom.scale))} fontWeight={500} textAnchor="middle" fill={active ? markers[1] : '#a0beca'}
              stroke="#0b1820" strokeWidth={5} paintOrder="stroke">{short(edge.label, 8)}</text>}
          </g>;
        })}
        {[...positions.values()].map(dot => {
          const {x,y,r,id,name} = dot;
          const important = highlighted(id);
          const selected = !selectedEdge && id === focus;
          const faded = (selectedEdge || current) && !important;
          const group = dot.group % palette.length;
          const color = palette[group];
          const labelCell = Math.round(x*zoom.scale/92)+'/'+Math.round(y*zoom.scale/32);
          const showLabel = positions.size < 32 || important || zoom.scale > 0.92 || (r >= 11 && !labels.has(labelCell));
          if (showLabel) labels.add(labelCell);
          return <g key={id} data-atlas-node={id} transform={'translate('+x+' '+y+')'} className="atlas-dot" role="button"
            tabIndex={0} aria-label={name} aria-pressed={selected} opacity={faded ? 0.3 : 1}
            onClick={() => { if (!preventClick.current) onNode(id); }}
            onDoubleClick={() => { if (!preventClick.current) onNode(id, true); }}
            onKeyDown={e => selectKey(e, () => onNode(id,e.shiftKey))}>
            <title>{name} · {visible.nodes.get(id)?.docs.length} 份资料</title>
            <circle fill={'url(#'+prefix+'halo'+group+')'} r={r*3.1} pointerEvents="none"/>
            <circle fill="#091720" stroke={color} strokeOpacity={selected ? 1 : .42} strokeWidth={selected ? 2 : 1} r={r+4} />
            {selected && <circle fill="none" stroke={color} strokeDasharray="3 5" r={r+10} />}
            <circle r={r} fill={color} fillOpacity={selected ? 0.9 : 0.24} stroke={color} strokeWidth={1.5} />
            <circle r={r*.33} fill={selected ? '#09251f' : color} />
            {showLabel && <text y={r+25} textAnchor="middle" fill={selected ? color : '#e0edf2'} fontSize={Math.max(selected ? 16 : 14, Math.min(19,12 / zoom.scale))} fontWeight={530}
              stroke="#0a1720" strokeWidth={6} strokeLinejoin="round" paintOrder="stroke">{short(name, 13)}</text>}
          </g>;
        })}
      </g>
    </svg>
    {!!positions.size && <div className="atlas-tools">
      <button type="button" aria-label="放大图谱" title="放大" onClick={() => zoomButton(1.3)}><Plus/></button>
      <button type="button" aria-label="缩小图谱" title="缩小" onClick={() => zoomButton(1/1.3)}><Minus/></button>
      <button type="button" aria-label="适应窗口" title="重置位置并适应窗口" onClick={reset}><Maximize/></button>
      <button type="button" aria-label="导出当前画布 SVG" title="导出当前画布 SVG" onClick={downloadSVG}><Download/></button>
    </div>}
  </>;
}

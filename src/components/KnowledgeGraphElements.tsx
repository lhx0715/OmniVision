import { useEffect, useState } from 'react';
import { Handle, Position, useReactFlow, useStore, type Node } from 'reactflow';
import { ENTITY_COLORS, type GraphNodeData } from '@/lib/knowledgeGraph';

export function GraphViewport({ focus, nodes }: { focus: string | null; nodes: Node<GraphNodeData>[] }) {
  const { fitView, setCenter } = useReactFlow();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  useEffect(() => {
    if (!nodes.length || !width || !height) return;
    const frame = requestAnimationFrame(() => {
      const visible = focus ? nodes.filter(node => !node.data.dim) : nodes;
      if (focus && width < 1024 && visible.length) {
        // 窄屏上工具栏在顶部，详情卡片占据下方 35%，将聚焦节点放到中间的空白区。
        const xs = visible.map(node => node.position.x);
        const ys = visible.map(node => node.position.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const maxX = Math.max(...xs) + 60;
        const maxY = Math.max(...ys) + 60;
        const zoom = Math.max(0.2, Math.min(1.55, (width - 48) / (maxX - minX), (height * 0.65 - 150) / (maxY - minY)));
        setCenter((minX + maxX) / 2, (minY + maxY) / 2 + (height * 0.175 - 35) / zoom,
          { zoom, duration: 250 });
        return;
      }
      void fitView({
        nodes: visible,
        padding: 0.45, maxZoom: 1.55, duration: 250,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, setCenter, focus, nodes, width, height]);
  return null;
}

interface FloatingEdgeProps {
  id: string;
  source: string;
  target: string;
  style?: React.CSSProperties;
  label?: React.ReactNode;
}

export function FloatingEdge({
  id,
  source,
  target,
  style = {},
  label,
}: FloatingEdgeProps) {
  const sourceNode = useStore(store => store.nodeInternals.get(source));
  const targetNode = useStore(store => store.nodeInternals.get(target));

  if (!sourceNode || !targetNode) return null;

  const sourceX = sourceNode.position.x + (sourceNode.width || 40) / 2;
  const sourceY = sourceNode.position.y + (sourceNode.height || 40) / 2;
  const targetX = targetNode.position.x + (targetNode.width || 28) / 2;
  const targetY = targetNode.position.y + (targetNode.height || 28) / 2;

  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const angle = Math.atan2(dy, dx);

  // 让线段从节点边缘出发，而非中心
  const srcR = (sourceNode.width || 40) / 2;
  const tgtR = (targetNode.width || 28) / 2;
  const sx = sourceX + Math.cos(angle) * srcR;
  const sy = sourceY + Math.sin(angle) * srcR;
  const tx = targetX - Math.cos(angle) * tgtR;
  const ty = targetY - Math.sin(angle) * tgtR;

  if (!label) return <line x1={sx} x2={tx} y1={sy} y2={ty} style={style} />;
  const midX = (sx + tx) / 2;
  const midY = (sy + ty) / 2;

  const color = (style as { stroke?: string })?.stroke || '#8b5cf6';
  const pathD = `M ${sx} ${sy} L ${tx} ${ty}`;
  const labelWidth = Math.max(52, Math.min(168, String(label).length * 10 + 12));
  const filterId = `glow-${id}`;
  const gradId = `grad-${id}`;

  return (
    <g>
      <defs>
        <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id={gradId} x1={sx} y1={sy} x2={tx} y2={ty} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={color} stopOpacity="0.95" />
          <stop offset="50%" stopColor={color} stopOpacity="0.55" />
          <stop offset="100%" stopColor={color} stopOpacity="0.9" />
        </linearGradient>
      </defs>

      {/* 外层荧光辉光 */}
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth={6}
        strokeLinecap="round"
        opacity={0.18}
        filter={`url(#${filterId})`}
      />
      {/* 主线段 */}
      <path
        d={pathD}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={1.5}
        strokeLinecap="round"
      />
      {/* 终点亮点 */}
      <circle cx={tx} cy={ty} r={3} fill={color}>
        <animate attributeName="r" values="2.5;4;2.5" dur="2.4s" repeatCount="indefinite" />
      </circle>

      {/* 关系标签 */}
      {label && (
        <g>
          <rect
            x={midX - labelWidth / 2}
            y={midY - 9}
            width={labelWidth}
            height={18}
            rx={9}
            fill="#0a0a0b"
            fillOpacity={0.92}
            stroke={color}
            strokeWidth={1}
            strokeOpacity={0.65}
          />
          <rect
            x={midX - labelWidth / 2}
            y={midY - 9}
            width={labelWidth}
            height={18}
            rx={9}
            fill={color}
            fillOpacity={0.08}
          />
          <text
            x={midX}
            y={midY + 3.5}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#fafafa"
            fontSize={9}
            fontWeight={600}
            fontFamily="ui-monospace, monospace"
            letterSpacing="0.3px"
          >
            {typeof label === 'string' && label.length > 16 ? label.slice(0, 15) + '…' : label}
          </text>
        </g>
      )}
    </g>
  );
}

// ===== 自定义节点组件（三态：聚焦 / 邻居 / 暗淡）=====

export function EntityNode({ data }: { data: GraphNodeData }) {
  const color = ENTITY_COLORS[data.entityType || 'null'] || ENTITY_COLORS.null;
  const [hovered, setHovered] = useState(false);

  // 三态尺寸
  const baseSize = data.isRoot ? 44 : 28 + Math.min(data.degree * 6, 24);
  const size = data.isFocused
    ? 60
    : data.dim
      ? Math.max(baseSize - 8, 18)
      : baseSize;

  const showLabel = data.showLabel || data.isFocused || data.isRoot || data.isNeighbor || data.degree >= 3 || hovered;

  return (
    <div
      title={data.label}
      className="flex flex-col items-center justify-center rounded-full border-2 transition-all duration-300 cursor-pointer"
      style={{
        width: size,
        height: size,
        borderColor: data.isFocused
          ? color
          : data.dim
            ? `${color}20`
            : `${color}60`,
        backgroundColor: data.isFocused
          ? `${color}30`
          : data.dim
            ? `${color}04`
            : `${color}08`,
        boxShadow: data.isFocused
          ? `0 0 28px ${color}80, 0 0 60px ${color}40`
          : data.dim
            ? 'none'
            : data.isNeighbor
              ? `0 0 12px ${color}50`
              : `0 0 6px ${color}20`,
        opacity: data.dim ? 0.12 : 1,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <Handle type="source" position={Position.Right} style={{ opacity: 0, width: 1, height: 1, pointerEvents: 'none' }} />
      <Handle type="target" position={Position.Left} style={{ opacity: 0, width: 1, height: 1, pointerEvents: 'none' }} />
      {showLabel ? (
        <span
          className="font-mono text-zinc-100 truncate max-w-[140px] px-1 text-center"
          style={{ fontSize: data.isFocused ? 13 : data.isRoot ? 12 : 11 }}
        >
          {data.label}
        </span>
      ) : null}
    </div>
  );
}

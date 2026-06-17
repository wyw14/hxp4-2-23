import { GameState, HexCell, HexCoord, HexType } from './types';
import {
  coordKey,
  generateHexGrid,
  hexToPixel,
  hexCornersPath,
  getNeighbors,
  PixelCoord,
} from './hexUtils';

interface HexGridOptions {
  container: HTMLElement;
  size?: number;
  onCellClick?: (coord: HexCoord) => void;
  onCellHover?: (coord: HexCoord | null, pixel: PixelCoord | null) => void;
}

const COLORS = {
  [HexType.EMPTY]: { fill: '#2a2a4a', stroke: '#3a3a5a' },
  [HexType.NUTRIENT]: { fill: '#c68642', stroke: '#8b5a2b' },
  [HexType.POLLUTED]: { fill: '#8b0000', stroke: '#5c0000' },
  [HexType.MYCELIUM]: { fill: '#6ab04c', stroke: '#7ed957' },
  [HexType.START]: { fill: '#5fa8d3', stroke: '#7ec8e3' },
};

export class HexGridRenderer {
  private container: HTMLElement;
  private svg: SVGSVGElement;
  private rootGroup: SVGGElement;
  private size: number;
  private gameState: GameState | null = null;
  private onCellClick?: (coord: HexCoord) => void;
  private onCellHover?: (coord: HexCoord | null, pixel: PixelCoord | null) => void;
  private cellGroups = new Map<string, SVGGElement>();
  private pathPreviewGroup: SVGGElement | null = null;
  private reachableKeys = new Set<string>();
  private offsetX = 0;
  private offsetY = 0;

  private gridWidth = 0;
  private gridHeight = 0;
  private svgWidth = 0;
  private svgHeight = 0;

  private scale = 1;
  private panX = 0;
  private panY = 0;
  private defaultScale = 1;
  private minScale = 0.3;
  private maxScale = 3;
  private scaleStep = 0.08;

  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartPanX = 0;
  private dragStartPanY = 0;
  private dragThreshold = 5;
  private hasDragged = false;

  private boundHandleWheel: (e: WheelEvent) => void;
  private boundHandleMouseDown: (e: MouseEvent) => void;
  private boundHandleMouseMove: (e: MouseEvent) => void;
  private boundHandleMouseUp: (e: MouseEvent) => void;
  private boundHandleMouseLeave: () => void;

  constructor(options: HexGridOptions) {
    this.container = options.container;
    this.size = options.size ?? 36;
    this.onCellClick = options.onCellClick;
    this.onCellHover = options.onCellHover;

    this.boundHandleWheel = (e) => this.handleWheel(e);
    this.boundHandleMouseDown = (e) => this.handleMouseDown(e);
    this.boundHandleMouseMove = (e) => this.handleMouseMove(e);
    this.boundHandleMouseUp = (e) => this.handleMouseUp(e);
    this.boundHandleMouseLeave = () => this.handleSvgMouseLeave();

    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'hex-svg-wrapper');
    this.svg.style.cursor = 'grab';

    this.rootGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.rootGroup.setAttribute('class', 'hex-root-group');
    this.svg.appendChild(this.rootGroup);

    this.container.appendChild(this.svg);
    this.setupEventListeners();
  }

  setGameState(game: GameState): void {
    this.gameState = game;
    this.updateReachable();
    this.render();
    this.resetView();
  }

  private updateReachable(): void {
    this.reachableKeys.clear();
    if (!this.gameState) return;

    const myceliumKeys = new Set(this.gameState.myceliumCells.map(coordKey));

    for (const mycCoord of this.gameState.myceliumCells) {
      const neighbors = getNeighbors(mycCoord);
      for (const neighbor of neighbors) {
        const nKey = coordKey(neighbor);
        if (!this.gameState.cells[nKey]) continue;
        if (myceliumKeys.has(nKey)) continue;
        const cell = this.gameState.cells[nKey];
        if (cell.type === HexType.POLLUTED) continue;
        this.reachableKeys.add(nKey);
      }
    }
  }

  render(): void {
    if (!this.gameState) return;

    const radius = this.gameState.gridRadius;
    const coords = generateHexGrid(radius);

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of coords) {
      const p = hexToPixel(c, this.size);
      if (p.x - this.size < minX) minX = p.x - this.size;
      if (p.x + this.size > maxX) maxX = p.x + this.size;
      if (p.y - this.size < minY) minY = p.y - this.size;
      if (p.y + this.size > maxY) maxY = p.y + this.size;
    }

    const padding = 20;
    this.gridWidth = maxX - minX + padding * 2;
    this.gridHeight = maxY - minY + padding * 2;
    this.offsetX = -minX + padding;
    this.offsetY = -minY + padding;

    const containerRect = this.container.getBoundingClientRect();
    const maxContainerWidth = Math.min(containerRect.width || 900, 900);
    const maxContainerHeight = Math.min(window.innerHeight * 0.75, 700);

    this.defaultScale = Math.min(
      maxContainerWidth / this.gridWidth,
      maxContainerHeight / this.gridHeight,
      1
    );

    this.svgWidth = this.gridWidth;
    this.svgHeight = this.gridHeight;

    this.svg.setAttribute('viewBox', `0 0 ${this.svgWidth} ${this.svgHeight}`);
    this.svg.setAttribute('width', String(this.svgWidth));
    this.svg.setAttribute('height', String(this.svgHeight));

    this.svg.style.width = `${this.svgWidth}px`;
    this.svg.style.height = `${this.svgHeight}px`;
    this.svg.style.maxWidth = 'none';
    this.svg.style.height = 'auto';

    while (this.rootGroup.firstChild) {
      this.rootGroup.removeChild(this.rootGroup.firstChild);
    }
    this.cellGroups.clear();

    for (const coord of coords) {
      const key = coordKey(coord);
      const cell = this.gameState.cells[key];
      if (!cell) continue;

      const g = this.createCellElement(cell);
      this.rootGroup.appendChild(g);
      this.cellGroups.set(key, g);
    }

    this.renderMyceliumConnections();

    if (this.pathPreviewGroup) {
      this.rootGroup.appendChild(this.pathPreviewGroup);
    }

    this.updateTransform();
  }

  private createCellElement(cell: HexCell): SVGGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const key = coordKey(cell.coord);
    const pixel = hexToPixel(cell.coord, this.size);
    const cx = pixel.x + this.offsetX;
    const cy = pixel.y + this.offsetY;
    const color = COLORS[cell.type];

    g.setAttribute('class', `hex-cell${this.reachableKeys.has(key) ? ' reachable' : ''}`);
    g.setAttribute('data-q', String(cell.coord.q));
    g.setAttribute('data-r', String(cell.coord.r));

    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', hexCornersPath({ x: cx, y: cy }, this.size - 2));
    shape.setAttribute('fill', color.fill);
    shape.setAttribute('stroke', color.stroke);
    shape.setAttribute('stroke-width', this.reachableKeys.has(key) ? '2' : '1.5');
    shape.setAttribute('class', 'hex-shape');

    if (this.reachableKeys.has(key)) {
      shape.setAttribute('stroke', '#7ed957');
      shape.setAttribute('stroke-dasharray', '4 2');
    }

    g.appendChild(shape);

    this.addCellContent(cell, cx, cy, g);

    g.addEventListener('click', (e) => {
      if (this.hasDragged) {
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (this.onCellClick) {
        this.onCellClick(cell.coord);
      }
    });

    g.addEventListener('mouseenter', () => {
      if (this.isDragging) return;
      if (this.onCellHover) {
        const screenPixel = this.svgToScreen({ x: cx, y: cy });
        this.onCellHover(cell.coord, screenPixel);
      }
    });

    g.addEventListener('mouseleave', () => {
      if (this.onCellHover && !this.isDragging) {
        this.onCellHover(null, null);
      }
    });

    return g;
  }

  private addCellContent(cell: HexCell, cx: number, cy: number, g: SVGGElement): void {
    switch (cell.type) {
      case HexType.START: {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(cx));
        text.setAttribute('y', String(cy + 5));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('font-size', String(this.size * 0.6));
        text.setAttribute('fill', '#fff');
        text.textContent = '🏠';
        g.appendChild(text);
        break;
      }
      case HexType.NUTRIENT: {
        const connected = this.gameState?.connectedNutrients.includes(cell.nutrientId || '');
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(cx));
        text.setAttribute('y', String(cy + 5));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('font-size', String(this.size * 0.55));
        text.textContent = connected ? '✅' : '🪵';
        g.appendChild(text);
        break;
      }
      case HexType.POLLUTED: {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(cx));
        text.setAttribute('y', String(cy + 5));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('font-size', String(this.size * 0.5));
        text.textContent = '☢️';
        g.appendChild(text);
        break;
      }
      case HexType.MYCELIUM: {
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', String(cx));
        circle.setAttribute('cy', String(cy));
        circle.setAttribute('r', String(this.size * 0.3));
        circle.setAttribute('fill', '#a8e063');
        g.appendChild(circle);
        break;
      }
    }
  }

  private renderMyceliumConnections(): void {
    if (!this.gameState || this.gameState.myceliumCells.length < 2) return;

    const connections: SVGGElement = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    connections.setAttribute('pointer-events', 'none');

    const myceliumSet = new Set(this.gameState.myceliumCells.map(coordKey));

    for (const coord of this.gameState.myceliumCells) {
      const neighbors = getNeighbors(coord);
      for (const neighbor of neighbors) {
        if (!myceliumSet.has(coordKey(neighbor))) continue;

        const p1 = hexToPixel(coord, this.size);
        const p2 = hexToPixel(neighbor, this.size);

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(p1.x + this.offsetX));
        line.setAttribute('y1', String(p1.y + this.offsetY));
        line.setAttribute('x2', String(p2.x + this.offsetX));
        line.setAttribute('y2', String(p2.y + this.offsetY));
        line.setAttribute('stroke', '#7ed957');
        line.setAttribute('stroke-width', '3');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('opacity', '0.8');
        connections.appendChild(line);
      }
    }

    this.rootGroup.insertBefore(connections, this.rootGroup.firstChild);
  }

  showPathPreview(path: HexCoord[] | null): void {
    if (this.pathPreviewGroup) {
      if (this.pathPreviewGroup.parentNode) {
        this.pathPreviewGroup.parentNode.removeChild(this.pathPreviewGroup);
      }
      this.pathPreviewGroup = null;
    }

    if (!path || path.length < 2) return;

    this.pathPreviewGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.pathPreviewGroup.setAttribute('pointer-events', 'none');

    for (let i = 0; i < path.length - 1; i++) {
      const p1 = hexToPixel(path[i], this.size);
      const p2 = hexToPixel(path[i + 1], this.size);

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(p1.x + this.offsetX));
      line.setAttribute('y1', String(p1.y + this.offsetY));
      line.setAttribute('x2', String(p2.x + this.offsetX));
      line.setAttribute('y2', String(p2.y + this.offsetY));
      line.setAttribute('stroke', '#ffeb3b');
      line.setAttribute('stroke-width', '4');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-dasharray', '8 4');
      line.setAttribute('opacity', '0.9');
      this.pathPreviewGroup.appendChild(line);
    }

    for (let i = 1; i < path.length; i++) {
      const p = hexToPixel(path[i], this.size);
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(p.x + this.offsetX));
      circle.setAttribute('cy', String(p.y + this.offsetY));
      circle.setAttribute('r', String(6));
      circle.setAttribute('fill', '#ffeb3b');
      circle.setAttribute('opacity', '0.8');
      this.pathPreviewGroup.appendChild(circle);
    }

    this.rootGroup.appendChild(this.pathPreviewGroup);
  }

  private setupEventListeners(): void {
    this.svg.addEventListener('wheel', this.boundHandleWheel, { passive: false });
    this.svg.addEventListener('mousedown', this.boundHandleMouseDown);
    window.addEventListener('mousemove', this.boundHandleMouseMove);
    window.addEventListener('mouseup', this.boundHandleMouseUp);
    this.svg.addEventListener('mouseleave', this.boundHandleMouseLeave);
  }

  private handleSvgMouseLeave(): void {
    if (!this.isDragging && this.onCellHover) {
      this.onCellHover(null, null);
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    e.stopPropagation();

    const rect = this.svg.getBoundingClientRect();
    const mouseSvgX = (e.clientX - rect.left) * (this.svgWidth / rect.width);
    const mouseSvgY = (e.clientY - rect.top) * (this.svgHeight / rect.height);

    const delta = e.deltaY > 0 ? -this.scaleStep : this.scaleStep;
    const newScale = Math.max(this.minScale, Math.min(this.maxScale, this.scale + delta));

    if (newScale !== this.scale) {
      const scaleRatio = newScale / this.scale;
      this.panX = mouseSvgX - (mouseSvgX - this.panX) * scaleRatio;
      this.panY = mouseSvgY - (mouseSvgY - this.panY) * scaleRatio;
      this.scale = newScale;
      this.updateTransform();
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();

    this.isDragging = true;
    this.hasDragged = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragStartPanX = this.panX;
    this.dragStartPanY = this.panY;
    this.svg.style.cursor = 'grabbing';

    if (this.onCellHover) {
      this.onCellHover(null, null);
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.isDragging) return;

    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;

    if (!this.hasDragged && (Math.abs(dx) > this.dragThreshold || Math.abs(dy) > this.dragThreshold)) {
      this.hasDragged = true;
    }

    if (this.hasDragged) {
      const rect = this.svg.getBoundingClientRect();
      const svgScaleX = this.svgWidth / rect.width;
      const svgScaleY = this.svgHeight / rect.height;

      this.panX = this.dragStartPanX + dx * svgScaleX;
      this.panY = this.dragStartPanY + dy * svgScaleY;
      this.updateTransform();
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (!this.isDragging) return;

    this.isDragging = false;
    this.svg.style.cursor = 'grab';

    setTimeout(() => {
      this.hasDragged = false;
    }, 0);
  }

  private updateTransform(): void {
    this.rootGroup.setAttribute('transform', `translate(${this.panX}, ${this.panY}) scale(${this.scale})`);
  }

  private svgToScreen(svgCoord: PixelCoord): PixelCoord {
    const rect = this.svg.getBoundingClientRect();

    const transformedX = svgCoord.x * this.scale + this.panX;
    const transformedY = svgCoord.y * this.scale + this.panY;

    const screenX = transformedX * (rect.width / this.svgWidth) + rect.left;
    const screenY = transformedY * (rect.height / this.svgHeight) + rect.top;

    return { x: screenX, y: screenY };
  }

  resetView(): void {
    this.scale = this.defaultScale;
    this.panX = 0;
    this.panY = 0;
    this.updateTransform();
  }

  destroy(): void {
    this.svg.removeEventListener('wheel', this.boundHandleWheel);
    this.svg.removeEventListener('mousedown', this.boundHandleMouseDown);
    window.removeEventListener('mousemove', this.boundHandleMouseMove);
    window.removeEventListener('mouseup', this.boundHandleMouseUp);
    this.svg.removeEventListener('mouseleave', this.boundHandleMouseLeave);
    if (this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
  }
}

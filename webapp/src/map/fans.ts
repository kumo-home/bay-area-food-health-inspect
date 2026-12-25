/** 展开一次的时长，和 styles.css 里的一样 */
const FAN_MS = 280;

/** 事件卡片的展开和收拢：记着哪些店展开了多少（0 到 1），变了就叫 draw 重画 */
export class Fans {
  readonly open = new Map<string, number>();
  private frame = 0;
  private time = 0;
  /** moves：这家店要不要动画。评分视图的图标直接变大 */
  constructor(private motion: boolean, private moves: (key: string) => boolean, private draw: () => void) {}

  /** 换成新的目标。没列出来的收拢，收完就去掉 */
  aim(goals: Map<string, number>) {
    for (const key of goals.keys()) if (!this.open.has(key)) this.open.set(key, 0);
    this.stop();
    this.time = performance.now();
    this.step(goals, this.time);
  }

  stop() {
    cancelAnimationFrame(this.frame);
  }

  private step(goals: Map<string, number>, time: number) {
    const move = this.motion ? Math.max(0, time - this.time) / FAN_MS : 1;
    this.time = time;
    let moving = false;
    for (const [key, open] of this.open) {
      const goal = goals.get(key) ?? 0;
      const next = this.moves(key) ? (open < goal ? Math.min(goal, open + move) : Math.max(goal, open - move)) : goal;
      if (next === 0 && goal === 0) this.open.delete(key);
      else this.open.set(key, next);
      moving ||= next !== goal;
    }
    this.draw();
    if (moving) this.frame = requestAnimationFrame((t) => this.step(goals, t));
  }
}

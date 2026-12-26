/** Duration per expansion matches styles.css */
const FAN_MS = 280;

/** Toggle expand/collapse of event cards: track how many restaurants are expanded (0 to 1), trigger a
 * redraw when changed. */
export class Fans {
  readonly open = new Map<string, number>();
  private frame = 0;
  private time = 0;
  /** moves: Whether to animate this store. In the rating view, the icon simply grows larger. */
  constructor(private motion: boolean, private moves: (key: string) => boolean, private draw: () => void) {}

  /** Switch to new target. Consolidate unlisted items; remove after completion. */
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

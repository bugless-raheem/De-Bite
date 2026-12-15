export class AdminNotificationCursor {
  private readonly sentIds = new Set<number>();
  private highestId: number;

  constructor(lastEventId?: number) {
    this.highestId = lastEventId ?? 0;
    if (lastEventId !== undefined) this.sentIds.add(lastEventId);
  }

  get replayAfterId(): number {
    return this.highestId;
  }

  setBaseline(id: number): void {
    if (id > this.highestId) this.highestId = id;
  }

  shouldSend(id: number): boolean {
    if (this.sentIds.has(id)) return false;
    this.sentIds.add(id);
    if (id > this.highestId) this.highestId = id;
    return true;
  }
}

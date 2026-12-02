// The cursor is the last applied frame. Playback and seeking share one writer
// because WebTiles messages are ordered deltas, including menu and map updates.
export class ReplayTimeline {
    constructor(data, {applyFrame, reset, render, setSeeking}, {autoplay, speed}) {
        this.data = data;
        this.applyFrame = applyFrame;
        this.reset = reset;
        this.render = render;
        this.setSeeking = setSeeking;
        this.playing = autoplay;
        this.speed = speed;
        this.index = -1;
        this.target = null;
    }

    seek(index) {
        this.target = Math.max(0, Math.min(index, this.data.length - 1));
        this.wake?.();
    }

    step(offset) {
        this.seek((this.target ?? Math.max(this.index, 0)) + offset);
    }

    stop() {
        this.stopped = true;
        this.wake?.();
    }

    wait(ms) {
        return new Promise(resolve => {
            let timer;
            const finish = interrupted => {
                clearTimeout(timer);
                this.wake = null;
                resolve(interrupted);
            };
            this.wake = () => finish(true);
            if (ms !== undefined) timer = setTimeout(() => finish(false), ms);
        });
    }

    async applyNext() {
        const next = this.index + 1;
        await this.applyFrame(this.data[next], next);
        this.index = next;
    }

    async run(startIndex) {
        this.seek(startIndex);
        try {
            while (!this.stopped) {
                if (this.target !== null) {
                    const target = this.target;
                    this.setSeeking(true, this.index, target);
                    if (target < this.index) {
                        await this.reset();
                        this.index = -1;
                    }
                    let deadline = performance.now() + 16;
                    while (!this.stopped && this.target === target && this.index < target) {
                        await this.applyNext();
                        if (performance.now() >= deadline) {
                            this.setSeeking(true, this.index, target);
                            await new Promise(resolve => setTimeout(resolve, 0));
                            deadline = performance.now() + 16;
                        }
                    }
                    if (this.stopped || this.target !== target) continue;
                    this.target = null;
                    this.setSeeking(false);
                }

                const atEnd = this.index === this.data.length - 1;
                if (atEnd) this.playing = false;
                const delay = atEnd ? 0 : Math.max(0,
                    this.data[this.index + 1].wtrec.timing - this.data[this.index].wtrec.timing);
                const adjusted = Math.min(delay / this.speed, 2000);
                this.render(this.index, delay, adjusted);
                if (!this.playing) {
                    await this.wait();
                } else if (!await this.wait(adjusted) && !this.stopped && this.target === null && this.playing) {
                    await this.applyNext();
                }
            }
        } finally {
            this.setSeeking(false);
        }
    }
}

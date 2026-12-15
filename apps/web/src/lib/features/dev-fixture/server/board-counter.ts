import type { BoardService } from "#lib/features/board/server/board.service.ts";

export type CountingBoard = BoardService & {
  calls(): { reads: number; versions: number };
  reset(): void;
};

/** Dev wrapper counting board reads and version reads, for the request-count proofs. */
export function countingBoard(inner: BoardService): CountingBoard {
  let reads = 0;
  let versions = 0;
  return {
    read(projectId) {
      reads++;
      return inner.read(projectId);
    },
    version(projectId) {
      versions++;
      return inner.version(projectId);
    },
    calls: () => ({ reads, versions }),
    reset() {
      reads = 0;
      versions = 0;
    },
  };
}

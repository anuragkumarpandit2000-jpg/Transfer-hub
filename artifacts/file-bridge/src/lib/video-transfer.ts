export let pendingVideoFile: File | null = null;

export const setPendingVideoFile = (file: File | null) => {
  pendingVideoFile = file;
};

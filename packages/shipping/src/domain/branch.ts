/** The branch a change is pushed to and its pull request comes from. */
export const changeBranch = (changeName: string): string => `livespec/${changeName}`;

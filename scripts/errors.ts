/**
 * Errors shared by the scripts.
 */

/** An expected failure (bad input, unexpected dist, missing tool): printed as one line, without a stack trace */
export class UserError extends Error {}

/**
 * Runs the main function of a script: a UserError prints one line (after the prefix) and exits with 1,
 * any other error keeps its stack trace.
 */
export async function runMain(main: () => Promise<void>, prefix = ''): Promise<void> {
    try {
        await main();
    } catch (error) {
        if (!(error instanceof UserError)) throw error;
        console.error(prefix + error.message);
        process.exitCode = 1;
    }
}

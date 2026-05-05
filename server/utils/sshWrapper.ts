import { SysLogService } from '../services/sysLogService';

type HealingStrategy<T> = (error: Error) => Promise<T | null>;

const defaultHealingStrategy = async <T>(error: Error): Promise<T | null> => {
  SysLogService.warn(`[SSH] Default healing strategy: Operation failed, no automatic healing implemented. Error: ${error.message}`);
  return null; // Indicates no automatic healing
};

export async function sshWrapper<T>(
  operationName: string,
  operation: () => Promise<T>,
  healingStrategy: HealingStrategy<T> = defaultHealingStrategy
): Promise<T> {
  // Sense
  SysLogService.debug(`[SSH] Sensing operation: ${operationName}`);
  try {
    const result = await operation();
    SysLogService.info(`[SSH] Operation ${operationName} successful.`);
    return result;
  } catch (error: any) {
    // Diagnose
    SysLogService.error(`[SSH] Diagnosis for ${operationName}: ${error.message}`, { error });

    // Heal
    const healedResult = await healingStrategy(error);

    if (healedResult !== null) {
      // Act (with healing)
      SysLogService.warn(`[SSH] Operation ${operationName} healed and acted successfully.`);
      return healedResult;
    } else {
      // Act (escalate)
      SysLogService.critical(`[SSH] Operation ${operationName} failed and could not be healed. Escalating.`);
      throw error; // Re-throw if healing fails
    }
  }
}

async function main() {
  const mod = await import('../server/services/askStudioAgent');
  const AskStudioAgent =
    (mod as any).AskStudioAgent ||
    (mod as any).default?.AskStudioAgent ||
    (mod as any).default;
  const agent = new AskStudioAgent();

  try {
    const res = await agent.executePrompt('Wait! Generate a short test plan.');
    console.log('ASKSTUDIO_STRICT_RESULT_START');
    console.log(String(res).slice(0, 1500));
    console.log('ASKSTUDIO_STRICT_RESULT_END');
  } finally {
    await agent.cleanup();
  }
}

main().catch((error) => {
  console.error('ASKSTUDIO_STRICT_ERROR:', error?.message || String(error));
  process.exit(1);
});

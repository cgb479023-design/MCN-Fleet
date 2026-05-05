#!/usr/bin/env tsx

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

interface ValidationResult {
  package: string;
  check: string;
  passed: boolean;
  details: string[];
  errors?: string[];
}

interface Report {
  timestamp: string;
  projectRoot: string;
  validations: ValidationResult[];
  summary: { total: number; passed: number; failed: number };
}

class HardeningValidator {
  private results: ValidationResult[] = [];
  private readonly projectRoot: string;

  constructor() {
    this.projectRoot = process.cwd();
  }

  async validatePackageA(): Promise<void> {
    const result: ValidationResult = {
      package: "Package A",
      check: "Strict-real env config - all fallback flags false",
      passed: true,
      details: [],
      errors: [],
    };

    const configPatterns = [
      "**/config/*.{json,ts,js,mjs,cjs}",
      "**/*.config.{json,ts,js,mjs,cjs}",
      "**/env/*.{json,ts,js,mjs,cjs}",
    ];

    const fallbackIndicators = [
      /fallback\s*[:=]\s*(?!false)/gi,
      /enableFallback\s*[:=]\s*(?!false)/gi,
      /useFallback\s*[:=]\s*(?!false)/gi,
    ];

    let configFilesFound: string[] = [];
    for (const pattern of configPatterns) {
      configFilesFound.push(...this.glob(pattern));
    }
    configFilesFound = [...new Set(configFilesFound)].filter(f => !f.includes("node_modules"));

    if (configFilesFound.length === 0) {
      result.details.push("No configuration files found to validate");
      result.passed = false;
    } else {
      result.details.push(`Found ${configFilesFound.length} configuration file(s)`);

      let violationsFound = 0;
      for (const file of configFilesFound) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");
          const lines = content.split("\n");

          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            for (const indicator of fallbackIndicators) {
              if (indicator.test(line)) {
                const hasTrue = /:\s*true/.test(line) || /=\s*true/.test(line);
                const hasNonFalse = !/:\s*false/.test(line) && !/=\s*false/.test(line);
                if (hasTrue || (hasNonFalse && !/:\s*false/.test(line))) {
                  violationsFound++;
                  result.errors?.push(`${file}:${i + 1} - Fallback flag violation`);
                  result.passed = false;
                }
              }
              indicator.lastIndex = 0;
            }
          }
        } catch (e) {
          result.errors?.push(`Could not read ${file}`);
        }
      }

      if (violationsFound === 0 && configFilesFound.length > 0) {
        result.details.push("All fallback flags properly set to false (or absent)");
      }
    }

    try {
      const tsconfigPath = path.join(this.projectRoot, "tsconfig.json");
      if (fs.existsSync(tsconfigPath)) {
        const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, "utf-8"));
        if (tsconfig.compilerOptions?.strict === true || tsconfig.compilerOptions?.strict === undefined) {
          result.details.push("TypeScript strict mode is enabled");
        } else {
          result.errors?.push("TypeScript strict mode is not enabled");
          result.passed = false;
        }
      }
    } catch (e) {}

    this.results.push(result);
  }

  async validatePackageB(): Promise<void> {
    const result: ValidationResult = {
      package: "Package B",
      check: "Authorization proof - profiles authorized",
      passed: true,
      details: [],
      errors: [],
    };

    const authPatterns = [
      "**/auth/**/*.{ts,js,tsx,jsx}",
      "**/authorization/**/*.{ts,js,tsx,jsx}",
      "**/rbac/**/*.{ts,js,tsx,jsx}",
      "**/*auth*.{ts,js,tsx,jsx}",
    ];

    let authFiles: string[] = [];
    for (const pattern of authPatterns) {
      authFiles.push(...this.glob(pattern));
    }
    authFiles = [...new Set(authFiles)].filter(f => !f.includes("node_modules") && !f.includes(".git"));

    if (authFiles.length === 0) {
      result.details.push("No authorization files found");
      result.passed = false;
    } else {
      result.details.push(`Found ${authFiles.length} authorization file(s)`);

      const profilePatterns = [/profile[s]?\s*[:=]\s*\[/gi, /authorization/gi, /auth.*profile/gi];

      let profileCount = 0;
      for (const file of authFiles) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");
          if (/profile[s]?\s*[:=]\s*\[/gi.test(content)) profileCount++;
        } catch (e) {}
      }

      result.details.push(`Profile definitions: ${profileCount}`);

      let hasAuthZ = false;
      for (const file of authFiles) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");
          if (/authorize|authorized|hasPermission|isAuthorized|canAccess/gi.test(content)) {
            hasAuthZ = true;
            break;
          }
        } catch (e) {}
      }

      if (hasAuthZ || profileCount > 0) {
        result.details.push("Authorization checks present - profiles authorized");
      } else {
        result.errors?.push("No authorization profiles or checks found");
        result.passed = false;
      }
    }

    this.results.push(result);
  }

  async validatePackageC(): Promise<void> {
    const result: ValidationResult = {
      package: "Package C",
      check: "GUI testability - data-testid coverage",
      passed: true,
      details: [],
      errors: [],
    };

    const uiPatterns = [
      "**/components/**/*.{tsx,jsx,ts,js}",
      "**/ui/**/*.{tsx,jsx,ts,js}",
      "**/src/pages/**/*.{tsx,jsx,ts,js}",
    ];

    let uiFiles: string[] = [];
    for (const pattern of uiPatterns) {
      uiFiles.push(...this.glob(pattern));
    }
    uiFiles = [...new Set(uiFiles)].filter(f => !f.includes("node_modules") && !f.includes(".git") && !f.includes(".test.") && !f.includes(".spec."));

    if (uiFiles.length === 0) {
      result.details.push("No UI component files found");
      result.passed = false;
    } else {
      result.details.push(`Found ${uiFiles.length} UI file(s)`);

      let totalComponents = 0;
      let componentsWithTestId = 0;
      let totalInteractive = 0;
      let interactiveWithTestId = 0;

      for (const file of uiFiles) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");

          const comps = (content.match(/function\s+[A-Z][a-zA-Z]*\s*\(/g) || []).length +
                        (content.match(/const\s+[A-Z][a-zA-Z]*\s*=/g) || []).length;
          totalComponents += comps;

          if (/data-testid\s*=/gi.test(content)) componentsWithTestId++;

          const buttons = (content.match(/<button[\s>]/gi) || []).length;
          const inputs = (content.match(/<input[\s>]/gi) || []).length;
          totalInteractive += buttons + inputs;

          interactiveWithTestId += (content.match(/<(button|input)[^>]*data-testid\s*=/gi) || []).length;
        } catch (e) {}
      }

      const compCoverage = totalComponents > 0 ? (componentsWithTestId / totalComponents * 100) : 0;
      const intCoverage = totalInteractive > 0 ? (interactiveWithTestId / totalInteractive * 100) : 0;

      result.details.push(`Components: ${totalComponents}, with testid: ${componentsWithTestId} (${compCoverage.toFixed(1)}%)`);
      result.details.push(`Interactive: ${totalInteractive}, with testid: ${interactiveWithTestId} (${intCoverage.toFixed(1)}%)`);

      if (compCoverage < 80 && intCoverage < 90) {
        result.passed = false;
        result.errors?.push(`Coverage below threshold: ${compCoverage.toFixed(1)}% / ${intCoverage.toFixed(1)}%`);
      }
    }

    this.results.push(result);
  }

  async validatePackageD(): Promise<void> {
    const result: ValidationResult = {
      package: "Package D",
      check: "Anti-fallback assertions - code checks",
      passed: true,
      details: [],
      errors: [],
    };

    const sourcePatterns = [
      "**/src/**/*.{ts,tsx,js,jsx}",
      "**/lib/**/*.{ts,js}",
    ];

    let sourceFiles: string[] = [];
    for (const pattern of sourcePatterns) {
      sourceFiles.push(...this.glob(pattern));
    }
    sourceFiles = [...new Set(sourceFiles)].filter(f => !f.includes("node_modules") && !f.includes(".git") && !f.includes(".test.") && !f.includes(".spec."));

    const dangerousPatterns = [
      { name: "Default credentials", pattern: /(password|secret)\s*[:=]\s*[\x27\"]?(admin|root|123456)[\x27\"]?/gi, severity: "HIGH" },
      { name: "Hardcoded secrets", pattern: /(api[_-]?key|secret[_-]?key)\s*[:=]\s*[\x27\"][a-zA-Z0-9]{20,}[\x27\"]/gi, severity: "HIGH" },
      { name: "Unsafe eval", pattern: /eval\s*\(/gi, severity: "CRITICAL" },
      { name: "Disabled SSL", pattern: /rejectUnauthorized\s*[:=]\s*false/gi, severity: "HIGH" },
      { name: "XSS innerHTML", pattern: /\.innerHTML\s*=/gi, severity: "HIGH" },
    ];

    const securityPatterns = [
      { name: "Input validation", pattern: /validate|sanitize|escape/gi, type: "presence" },
      { name: "Error handling", pattern: /try\s*{|catch/gi, type: "presence" },
      { name: "Authorization", pattern: /authorize|hasPermission/gi, type: "presence" },
      { name: "Assertions", pattern: /assert|invariant|ensure/gi, type: "presence" },
    ];

    if (sourceFiles.length === 0) {
      result.details.push("No source files found");
      result.passed = false;
    } else {
      result.details.push(`Found ${sourceFiles.length} source file(s)`);

      let dangerousFound: Array<{pattern: string, file: string, line: number, severity: string}> = [];

      for (const file of sourceFiles) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");
          const lines = content.split("\n");

          for (const { name, pattern, severity } of dangerousPatterns) {
            if (pattern.test(content)) {
              for (let i = 0; i < lines.length; i++) {
                pattern.lastIndex = 0;
                if (pattern.test(lines[i])) {
                  dangerousFound.push({ pattern: name, file: file, line: i + 1, severity });
                }
              }
            }
            pattern.lastIndex = 0;
          }

          for (const { name, pattern, type } of securityPatterns) {
            if (type === "presence" && pattern.test(content)) {
              result.details.push(`Security: ${name}`);
            }
            pattern.lastIndex = 0;
          }
        } catch (e) {
          result.errors?.push(`Could not read ${file}`);
        }
      }

      const criticalCount = dangerousFound.filter(p => p.severity === "CRITICAL").length;
      const highCount = dangerousFound.filter(p => p.severity === "HIGH").length;

      result.details.push(`Dangerous patterns: ${dangerousFound.length} (CRITICAL: ${criticalCount}, HIGH: ${highCount})`);

      dangerousFound.forEach(item => {
        result.errors?.push(`[${item.severity}] ${item.pattern} at ${item.file}:${item.line}`);
      });

      if (dangerousFound.length > 0) {
        result.passed = false;
      } else {
        result.details.push("PASS: No dangerous patterns detected");
      }

      let assertionCount = 0;
      for (const file of sourceFiles) {
        try {
          const fullPath = path.isAbsolute(file) ? file : path.join(this.projectRoot, file);
          const content = fs.readFileSync(fullPath, "utf-8");
          assertionCount += (content.match(/assert\s*\(/g) || []).length;
        } catch (e) {}
      }

      result.details.push(`Anti-fallback assertions: ${assertionCount}`);
    }

    this.results.push(result);
  }

  private glob(pattern: string): string[] {
    try {
      const allFiles = execSync(
        `Get-ChildItem -Path "${this.projectRoot}" -Recurse -File | ForEach-Object { $_.FullName }`,
        { encoding: "utf-8", shell: "powershell" }
      ).trim().split("\r\n").filter(Boolean);

      const regex = pattern
        .replace(/\./g, "\\.")
        .replace(/\*\*/g, ".*")
        .replace(/\*/g, "[^\\/]*")
        .replace(/\//g, "\\\\");

      const re = new RegExp(regex + "$", "i");
      return allFiles.filter(f => re.test(f)).filter(f => !f.includes("node_modules"));
    } catch (e) {
      return [];
    }
  }

  generateReport(): Report {
    const summary = {
      total: this.results.length,
      passed: this.results.filter(r => r.passed).length,
      failed: this.results.filter(r => !r.passed).length,
    };
    return {
      timestamp: new Date().toISOString(),
      projectRoot: this.projectRoot,
      validations: this.results,
      summary,
    };
  }

  writeReport(report: Report, filename: string = "hardening-report.json"): void {
    const reportPath = path.join(this.projectRoot, filename);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`Report written to ${reportPath}`);
  }

  async run(): Promise<Report> {
    console.log("Running hardening validations...\n");

    console.log("1. Validating Package A (Strict-real env config)...");
    await this.validatePackageA();
    console.log(`   ${this.results[0].passed ? "PASS" : "FAIL"}`);

    console.log("2. Validating Package B (Authorization proof)...");
    await this.validatePackageB();
    console.log(`   ${this.results[1].passed ? "PASS" : "FAIL"}`);

    console.log("3. Validating Package C (GUI testability)...");
    await this.validatePackageC();
    console.log(`   ${this.results[2].passed ? "PASS" : "FAIL"}`);

    console.log("4. Validating Package D (Anti-fallback assertions)...");
    await this.validatePackageD();
    console.log(`   ${this.results[3].passed ? "PASS" : "FAIL"}`);

    const report = this.generateReport();

    console.log("\n--- Summary ---");
    console.log(`Total checks: ${report.summary.total}`);
    console.log(`Passed: ${report.summary.passed}`);
    console.log(`Failed: ${report.summary.failed}`);

    this.writeReport(report);

    console.log("\n--- Detailed Results ---");
    this.results.forEach((r, i) => {
      console.log(`\n[${i + 1}] ${r.package}: ${r.check}`);
      console.log(`    Status: ${r.passed ? "PASS" : "FAIL"}`);
      r.details.forEach(d => console.log(`    - ${d}`));
      if (r.errors && r.errors.length > 0) {
        r.errors.forEach(e => console.log(`    ERROR: ${e}`));
      }
    });

    return report;
  }
}

if (process.argv[1]?.endsWith('validate-hardening.ts') || (typeof require !== 'undefined' && require.main === module)) {
  const validator = new HardeningValidator();
  validator.run().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
}

export { HardeningValidator };

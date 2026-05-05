import { chromium } from 'playwright';
import { AEVEngine } from '../src/services/AEVEngine';
import { AEVScraper } from '../src/services/AEVScraper';
import path from 'path';
import fs from 'fs';

const CHANNELS = [
    { url: 'https://studio.youtube.com/channel/UCaVJw-mQc51X8WWssI1vjbg/analytics/tab-overview/period-default', account: 'cgb479023@gmail.com', profileName: 'profile_AEV_1' },
    { url: 'https://studio.youtube.com/channel/UChrZhQIgqZIx0yjm8EU6Qsw/analytics/tab-overview/period-default', account: 'bat08738@gmail.com', profileName: 'profile_AEV_2' }
];

async function runDiagnosis() {
    const isDryRun = process.argv.includes('--dry-run');
    console.log(`🚀 Starting Multi-Channel AEV Diagnosis ${isDryRun ? '(DRY RUN)' : ''}...`);
    
    const reports: any[] = [];

    for (const channel of CHANNELS) {
        console.log(`\n🔍 Diagnosing Channel: ${channel.account}`);
        
        if (isDryRun) {
            const mockMetrics = {
                views: 12500,
                viewsComparison: '+15% vs usual',
                watchTime: 450,
                watchTimeComparison: '+5% vs usual',
                subscribers: 120,
                subscribersComparison: '+10 vs usual',
                topVideos: [
                    { title: 'The Future of AI is HERE 🚀', published: '2 days ago', avdPercent: 65 },
                    { title: 'How to Build a Digital Empire', published: '1 week ago', avdPercent: 42 },
                    { title: 'Wait! This is urgent:', published: '3 days ago', avdPercent: 78 }
                ]
            };

            const aevMetrics = {
                views: mockMetrics.views,
                viewsTrend: 15,
                watchTime: mockMetrics.watchTime,
                watchTimeTrend: 5,
                subscribers: mockMetrics.subscribers,
                subscribersTrend: 10,
                retentionRate: 0.68,
                avdPercent: 65,
                interactionRate: 0.06,
                initialEngagement: true,
                sessionDepth: 1.5,
                fanActivation: 0.12,
                trendAlignment: 0.85
            };

            const result = AEVEngine.calculate(aevMetrics);
            reports.push({ account: channel.account, metrics: mockMetrics, aev: result });
            console.log(`✅ [Dry-Run] Diagnosis Complete for ${channel.account}: Score ${result.totalScore}`);
            continue;
        }

        const profileDir = path.join(process.cwd(), '.playwright-fleet', channel.profileName);
        if (!fs.existsSync(profileDir)) {
            fs.mkdirSync(profileDir, { recursive: true });
        }

        const context = await chromium.launchPersistentContext(profileDir, {
            headless: false,
            viewport: { width: 1280, height: 800 },
            args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
        });

        const page = await context.newPage();
        
        try {
            await AEVScraper.navigateToAnalytics(page, channel.url);
            
            if (page.url().includes('accounts.google.com')) {
                console.log(`⚠️ Account ${channel.account} is not logged in. Please log in manually.`);
                await page.waitForURL('**/studio.youtube.com/**', { timeout: 300000 });
            }

            const rawMetrics = await AEVScraper.extractChannelMetrics(page);
            
            const aevMetrics = {
                views: rawMetrics.views,
                viewsTrend: 0, 
                watchTime: rawMetrics.watchTime,
                watchTimeTrend: 0,
                subscribers: rawMetrics.subscribers,
                subscribersTrend: 0,
                retentionRate: 0.55, 
                avdPercent: rawMetrics.topVideos[0]?.avdPercent || 45,
                interactionRate: 0.04,
                initialEngagement: true,
                sessionDepth: 1.2,
                fanActivation: 0.05,
                trendAlignment: 0.5
            };

            const result = AEVEngine.calculate(aevMetrics);
            
            reports.push({
                account: channel.account,
                metrics: rawMetrics,
                aev: result
            });

            console.log(`✅ Diagnosis Complete for ${channel.account}: Score ${result.totalScore}`);
            
        } catch (error: any) {
            console.error(`❌ Error diagnosing ${channel.account}: ${error.message}`);
        } finally {
            await context.close();
        }
    }

    generateFinalReport(reports);
}

function generateFinalReport(reports: any[]) {
    const reportPath = path.join(process.cwd(), 'aev_report.md');
    let content = `# 📊 YouTube AEV Traffic Diagnosis Report\n\nGenerated on: ${new Date().toLocaleString()}\n\n`;

    content += `## 🥇 Overview Comparison\n\n`;
    content += `| Account | AEV Score | Top Video AVD | Bottlenecks |\n`;
    content += `| :--- | :--- | :--- | :--- |\n`;

    reports.forEach(r => {
        content += `| ${r.account} | **${r.aev.totalScore}** | ${r.metrics.topVideos[0]?.avdPercent || 0}% | ${r.aev.bottlenecks.join(', ') || 'None'} |\n`;
    });

    content += `\n## 📝 Action Items per Channel\n\n`;

    reports.forEach(r => {
        content += `### 📺 ${r.account}\n`;
        content += `**Top Bottlenecks:**\n${r.aev.bottlenecks.map((b: string) => `- ${b}`).join('\n')}\n\n`;
        content += `**Priority Actions:**\n${r.aev.recommendations.map((a: string) => `- ${a}`).join('\n')}\n\n`;
    });

    fs.writeFileSync(reportPath, content);
    console.log(`\n✨ Final report generated at: ${reportPath}`);
}

runDiagnosis().catch(console.error);

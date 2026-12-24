"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const tagger_1 = require("../lib/tagger");
const characters_json_1 = __importDefault(require("../config/characters.json"));
const test_cases_json_1 = __importDefault(require("../config/test-cases.json"));
function runTestSuite() {
    console.log(`=== RUNNING AUTO-TAG TEST SUITE ===`);
    console.log(`Loaded ${characters_json_1.default.length} characters from dictionary.\n`);
    let passedCount = 0;
    const cases = test_cases_json_1.default;
    for (const tc of cases) {
        const matched = (0, tagger_1.matchCharacters)(tc.input, characters_json_1.default);
        const actualSlugs = matched.map((c) => c.slug).sort();
        const expected = [...tc.expectedSlugs].sort();
        const isPassed = actualSlugs.length === expected.length &&
            actualSlugs.every((slug, index) => slug === expected[index]);
        const statusIcon = isPassed ? "✅ [PASS]" : "❌ [FAIL]";
        console.log(`${statusIcon} ${tc.id}: ${tc.description}`);
        console.log(`   💬 Input: "${tc.input}"`);
        if (matched.length > 0) {
            const tagList = matched.map((c) => `${c.name} (${c.slug})`).join(", ");
            console.log(`   🏷️  Matched Tags: [ ${tagList} ]`);
        }
        else {
            console.log(`   🏷️  Matched Tags: [ Không có tag nào ]`);
        }
        if (!isPassed) {
            console.log(`   ⚠️  Expected Slugs: [ ${expected.join(", ")} ]`);
            console.log(`   ⚠️  Actual Slugs:   [ ${actualSlugs.join(", ")} ]`);
        }
        console.log("--------------------------------------------------");
        if (isPassed)
            passedCount++;
    }
    console.log(`\nTổng kết: ${passedCount}/${cases.length} test cases passed.`);
}
runTestSuite();

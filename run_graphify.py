#!/usr/bin/env python3
"""Generate knowledge graph for MCN Fleet project using graphify."""

import json
import sys
from pathlib import Path

# Change to project directory
project_dir = Path(r"G:\MCN Fleet")
import os
os.chdir(project_dir)

# Create output directory
output_dir = project_dir / "graphify-out"
output_dir.mkdir(exist_ok=True)

print(f"Starting graphify for: {project_dir}")
print(f"Output directory: {output_dir}")

# Step 1: Detect files
print("\n=== Step 1: Detecting files ===")
from graphify.detect import detect
result = detect(Path('.'))
print(f"Total files: {result.get('total_files', 0)}")
print(f"Total words: {result.get('total_words', 0)}")
print(f"Files by type: {result.get('files', {})}")

# Save detection result
with open(output_dir / '.graphify_detect.json', 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)

# Step 2: Extract entities and relationships
print("\n=== Step 2: Extracting entities ===")
from graphify.extract import collect_files, extract

code_files = []
for f in result.get('files', {}).get('code', []):
    path = Path(f)
    if path.is_dir():
        code_files.extend(collect_files(path))
    else:
        code_files.append(path)

print(f"Found {len(code_files)} code files")

if code_files:
    ast_result = extract(code_files)
    print(f"AST extraction: {len(ast_result['nodes'])} nodes, {len(ast_result['edges'])} edges")
    
    # Save AST result
    with open(output_dir / '.graphify_ast.json', 'w', encoding='utf-8') as f:
        json.dump(ast_result, f, ensure_ascii=False, indent=2)
else:
    ast_result = {'nodes': [], 'edges': [], 'input_tokens': 0, 'output_tokens': 0}
    with open(output_dir / '.graphify_ast.json', 'w', encoding='utf-8') as f:
        json.dump(ast_result, f, ensure_ascii=False, indent=2)

# Step 3: Build graph
print("\n=== Step 3: Building graph ===")
from graphify.build import build_from_json
from graphify.cluster import cluster, score_all
from graphify.analyze import god_nodes, surprising_connections, suggest_questions
from graphify.report import generate
from graphify.export import to_json, to_html

# Merge AST and semantic (semantic is empty for now since we skipped LLM extraction)
merged = {
    'nodes': ast_result['nodes'],
    'edges': ast_result['edges'],
    'hyperedges': [],
    'input_tokens': ast_result.get('input_tokens', 0),
    'output_tokens': ast_result.get('output_tokens', 0),
}

G = build_from_json(merged)
communities = cluster(G)
cohesion = score_all(G, communities)
tokens = {'input': merged.get('input_tokens', 0), 'output': merged.get('output_tokens', 0)}
gods = god_nodes(G)
surprises = surprising_connections(G, communities)
labels = {cid: 'Community ' + str(cid) for cid in communities}
questions = suggest_questions(G, communities, labels)

report = generate(G, communities, cohesion, labels, gods, surprises, result, tokens, str(project_dir), suggested_questions=questions)
(output_dir / 'GRAPH_REPORT.md').write_text(report, encoding='utf-8')
to_json(G, communities, str(output_dir / 'graph.json'))

analysis = {
    'communities': {str(k): v for k, v in communities.items()},
    'cohesion': {str(k): v for k, v in cohesion.items()},
    'gods': gods,
    'surprises': surprises,
    'questions': questions,
}
(output_dir / '.graphify_analysis.json').write_text(json.dumps(analysis, indent=2), encoding='utf-8')

print(f"Graph built: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} communities")

# Save labels
labels_dict = {str(k): f"Community {k}" for k in communities}
(output_dir / '.graphify_labels.json').write_text(json.dumps(labels_dict, indent=2), encoding='utf-8')

# Generate HTML visualization
if G.number_of_nodes() <= 5000:
    to_html(G, communities, str(output_dir / 'graph.html'), community_labels=labels or None)
    print(f"HTML visualization: {output_dir / 'graph.html'}")
else:
    print("Graph too large for HTML visualization (>5000 nodes)")

# Update report with labels
report = generate(G, communities, cohesion, labels, gods, surprises, result, tokens, str(project_dir), suggested_questions=questions)
(output_dir / 'GRAPH_REPORT.md').write_text(report, encoding='utf-8')

print("\n=== Graphify Complete ===")
print(f"Results saved to: {output_dir}")
print(f"  - graph.json: Main graph data")
print(f"  - GRAPH_REPORT.md: Human-readable report")
print(f"  - graph.html: Interactive visualization")

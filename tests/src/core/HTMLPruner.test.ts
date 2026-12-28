import {
	createHTMLPruner,
	HTMLPruner,
	parseDocument,
	pruneHTML,
	renderHTML,
	renderText,
} from '@src/core'
import { describe, expect, it } from 'vitest'

const ARTICLE_PAGE = `<!doctype html>
<html>
<head>
	<title>Quarterly Engineering Notes</title>
	<style>.nav { color: #333; margin: 0; padding: 12px; }</style>
	<script>window.__telemetry = { enabled: true, endpoint: '/collect', payload: 'verbose-bootstrap-config-blob' };</script>
</head>
<body>
	<header role="banner">
		<a href="/">Home</a>
		<a href="/products">Products</a>
		<a href="/pricing">Pricing</a>
		<a href="/docs">Documentation</a>
		<a href="/blog">Engineering Blog</a>
		<a href="/company">About Company</a>
		<a href="/careers">Careers Portal</a>
		<a href="/contact">Contact Support</a>
	</header>
	<nav aria-label="Main Navigation">
		<a href="/section/a">Architecture Overview</a>
		<a href="/section/b">Release Engineering</a>
		<a href="/section/c">Performance Benchmarks</a>
		<a href="/section/d">Security Advisories</a>
		<a href="/section/e">Community Guidelines</a>
		<a href="/section/f">Migration Handbook</a>
	</nav>
	<div id="cookie-consent-banner" class="cookie-consent modal">
		We use essential and analytics cookies to personalize content, measure campaign reach, remember user preferences, and deliver tailored recommendations across partner networks.
		<a href="/cookies">Cookie Policy</a>
		<a href="/privacy">Privacy Choices</a>
		<a href="/terms">Terms of Service</a>
	</div>
	<div class="sidebar-links">
		<a href="/related/1">Related Article One On Distributed Systems</a>
		<a href="/related/2">Related Article Two On Memory Allocation</a>
		<a href="/related/3">Related Article Three On Compiler Passes</a>
		<a href="/related/4">Related Article Four On Storage Engines</a>
		<a href="/related/5">Related Article Five On Browser Rendering</a>
		<a href="/related/6">Related Article Six On Network Transport</a>
		<a href="/related/7">Related Article Seven On Cache Coherence</a>
		<a href="/related/8">Related Article Eight On Runtime Profiling</a>
	</div>
	<aside role="complementary">
		<p>Subscribe to our weekly digest for curated product announcements, partner promotions, webinar invitations, and exclusive sponsor offers delivered straight to your inbox every Tuesday morning.</p>
		<a href="/subscribe">Subscribe Now</a>
		<a href="/sponsors">View All Sponsors</a>
	</aside>
	<main>
		<article>
			<header><h1>Deterministic Parsing at Scale</h1></header>
			<p>Total HTML parsing eliminates exception paths from ingestion pipelines and guarantees predictable memory bounds.</p>
			<p>Composite text density separates primary prose from surrounding link chrome without fragile selector lists.</p>
			<pre><code>const page = pruneHTML(source)</code></pre>
		</article>
	</main>
	<footer role="contentinfo">
		<a href="/legal">Legal Notice</a>
		<a href="/gdpr">GDPR Compliance</a>
		<a href="/accessibility">Accessibility Statement</a>
		<a href="/status">Service Status</a>
		<a href="/sitemap">Complete Sitemap</a>
		<a href="/press">Press Kit</a>
		<a href="/investors">Investor Relations</a>
		<a href="/trust">Trust Center</a>
		Copyright 2026 Example Corporation. All rights reserved worldwide across every regional subsidiary.
	</footer>
</body>
</html>`

const DOCS_PAGE = `<html><body>
	<nav><a href="/a">Getting Started</a><a href="/b">API Reference</a><a href="/c">Guides</a><a href="/d">Changelog</a><a href="/e">FAQ</a><a href="/f">Installation</a><a href="/g">Migration</a><a href="/h">Troubleshooting</a></nav>
	<div class="promo-newsletter">Sign up for monthly release notes, special events, developer workshops, and partner updates delivered directly to your inbox. <a href="/news">Join List</a> <a href="/archive">Past Issues</a></div>
	<div class="link-rail">
		<a href="/l1">Alpha Guide</a><a href="/l2">Beta Guide</a><a href="/l3">Gamma Guide</a>
		<a href="/l4">Delta Guide</a><a href="/l5">Epsilon Guide</a><a href="/l6">Zeta Guide</a>
		<a href="/l7">Eta Guide</a><a href="/l8">Theta Guide</a><a href="/l9">Iota Guide</a>
	</div>
	<aside role="complementary">
		<p>Looking for enterprise support, architecture reviews, or custom integration workshops? Reach our developer relations team anytime.</p>
		<a href="/enterprise">Enterprise Plans</a><a href="/workshops">Book Workshop</a>
	</aside>
	<div role="navigation"><a href="/prev">Previous Page</a><a href="/next">Next Page</a><a href="/index">Full Index</a></div>
	<main>
		<h2>Configuration Options</h2>
		<p>Every pruner option accepts a single finite threshold value and validates bounds before walking the AST.</p>
		<ul>
			<li>density sets the minimum composite text density score.</li>
			<li>link sets the maximum link-character ratio.</li>
			<li>minimum guards tiny snippets from full removal.</li>
		</ul>
	</main>
	<footer><a href="/edit">Edit Page</a><a href="/issues">Report Issue</a><a href="/license">MIT License</a><a href="/security">Security</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Use</a></footer>
</body></html>`

const TABLE_PAGE = `<html><body>
	<nav><a href="/store">Storefront</a><a href="/deals">Daily Deals</a><a href="/cart">Shopping Cart</a><a href="/account">My Account</a><a href="/help">Customer Service</a></nav>
	<div id="gdpr-popup">This website stores cookies on your device to optimize browsing speed, track marketing attribution, remember cart items, and display personalized offers. <a href="/prefs">Manage Settings</a></div>
	<aside>Sponsored accessories, warranty bundles, extended protection plans, and seasonal clearance promotions available now for eligible orders.</aside>
	<div class="footer-links">
		<a href="/ship">Shipping Rates</a><a href="/ret">Return Policy</a><a href="/track">Track Order</a>
		<a href="/gift">Gift Cards</a><a href="/bulk">Wholesale Orders</a><a href="/aff">Affiliates</a>
	</div>
	<section>
		<h1>Sensor Specifications</h1>
		<p>Compare pressure thresholds across standard industrial valve assemblies.</p>
		<table>
			<thead><tr><th>Model</th><th>Pressure</th><th>Port</th></tr></thead>
			<tbody>
				<tr><td>Valve Alpha</td><td>120 kPa</td><td>G1/4</td></tr>
				<tr><td>Valve Beta</td><td>240 kPa</td><td>G1/2</td></tr>
			</tbody>
		</table>
	</section>
	<footer><a href="/corp">Corporate Info</a><a href="/jobs">Jobs</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></footer>
</body></html>`

describe('HTMLPruner', () => {
	it('removes >= 60% chrome on article, docs, and table pages while preserving 100% of prose and tables', () => {
		const pruner = createHTMLPruner()
		expect(pruner.density).toBe(2)
		expect(pruner.link).toBe(0.5)
		expect(pruner.minimum).toBe(32)
		expect(pruner.sanitize).toBe(true)

		const article = pruner.prune(ARTICLE_PAGE)
		const articleText = renderText(article.document)
		expect(article.fallback).toBe(false)
		expect(article.dropped).toBeGreaterThanOrEqual(5)
		expect(1 - article.kept / article.original).toBeGreaterThanOrEqual(0.6)
		expect(articleText).toContain('Deterministic Parsing at Scale')
		expect(articleText).toContain('Total HTML parsing eliminates exception paths')
		expect(articleText).toContain('Composite text density separates primary prose')
		expect(articleText).toContain('const page = pruneHTML(source)')
		expect(articleText).not.toContain('Cookie Policy')
		expect(articleText).not.toContain('Investor Relations')
		expect(articleText).not.toContain('Related Article One')

		const docs = pruneHTML(DOCS_PAGE)
		const docsText = renderText(docs.document)
		expect(docs.fallback).toBe(false)
		expect(1 - docs.kept / docs.original).toBeGreaterThanOrEqual(0.6)
		expect(docsText).toContain('Configuration Options')
		expect(docsText).toContain('Every pruner option accepts a single finite threshold value')
		expect(docsText).toContain('density sets the minimum composite text density score.')
		expect(docsText).not.toContain('Alpha Guide')
		expect(docsText).not.toContain('Join List')

		const table = new HTMLPruner().prune(TABLE_PAGE)
		const tableText = renderText(table.document)
		expect(table.fallback).toBe(false)
		expect(1 - table.kept / table.original).toBeGreaterThanOrEqual(0.6)
		expect(tableText).toContain('Sensor Specifications')
		expect(tableText).toContain('Valve Alpha')
		expect(tableText).toContain('120 kPa')
		expect(tableText).toContain('Valve Beta')
		expect(tableText).toContain('240 kPa')
		expect(tableText).not.toContain('Manage Settings')
		expect(tableText).not.toContain('Shipping Rates')
	})

	it('falls back safely on tiny snippets and keeps XSS sanitization enforced', () => {
		const navOnly = pruneHTML('<nav><a href="/">Home</a> <a href="/docs">Docs</a></nav>')
		expect(navOnly.fallback).toBe(true)
		expect(navOnly.kept).toBeGreaterThan(0)
		expect(renderText(navOnly.document)).toContain('Home')

		const shortFragment = pruneHTML(parseDocument('<p>Short status note.</p>'))
		expect(shortFragment.fallback).toBe(false)
		expect(shortFragment.dropped).toBe(0)
		expect(renderText(shortFragment.document)).toBe('Short status note.')

		const unsafe = pruneHTML(
			'<article><p onclick="alert(1)">Safe text.</p><a href="javascript:alert(2)">Link</a><script>evil()</script><noscript>hidden</noscript></article>',
		)
		const rendered = renderHTML(unsafe.document)
		expect(rendered).not.toContain('onclick')
		expect(rendered).not.toContain('javascript:')
		expect(rendered).not.toContain('<script')
		expect(rendered).not.toContain('<noscript')
		expect(rendered).toContain('Safe text.')
	})

	it('rejects invalid density, link, and minimum bounds cleanly with RangeError', () => {
		expect(() => createHTMLPruner({ density: -1 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ density: -0 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ density: NaN })).toThrow(RangeError)
		expect(() => createHTMLPruner({ link: 1.1 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ link: -0.1 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ link: -0 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ minimum: -1 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ minimum: 1.5 })).toThrow(RangeError)
		expect(() => createHTMLPruner({ minimum: -0 })).toThrow(RangeError)
	})
})

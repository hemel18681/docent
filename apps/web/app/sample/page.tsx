import type { Metadata } from 'next';
import Script from 'next/script';

export const metadata: Metadata = {
  title: 'Sample website with the chat widget',
  description: 'A made-up shop page with the Docent chat widget on it, as a customer website would add it. Ask it a question and see the answer cite its source.',
};

/**
 * A made-up shop page with the widget on it, exactly as a customer's website would add it.
 * The owner opens it from Branding and embed to see the launcher button and the chat in place.
 */
export default function SamplePage() {
  return (
    <div className="sample-site">
      <p className="sample-banner" role="note">
        Sample page for trying the Docent widget. The shop below is made up. The chat button is in the bottom-right
        corner.
      </p>
      <header className="sample-head">
        <strong>Example Outdoor Co.</strong>
        <nav aria-label="Sample shop">
          <span>Shop</span>
          <span>Help</span>
          <span>Contact</span>
        </nav>
      </header>
      <main className="sample-main">
        <h1>Help centre</h1>
        <p>
          Questions about orders, returns or warranties? Ask our assistant in the corner. It answers from the same help
          articles your team uploaded in Documents.
        </p>
        <div className="sample-cards">
          <section>
            <h2>Shipping</h2>
            <p>Where we ship, how long it takes and what it costs.</p>
          </section>
          <section>
            <h2>Returns</h2>
            <p>How to send something back and when the refund arrives.</p>
          </section>
          <section>
            <h2>Warranty</h2>
            <p>What is covered and how to make a claim.</p>
          </section>
        </div>
      </main>
      <Script src="/widget.js" strategy="afterInteractive" />
    </div>
  );
}

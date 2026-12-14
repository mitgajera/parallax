export const ASSET_INFO = (
  <>
    <h4>One stock, every token on Solana</h4>
    <ul>
      <li>
        <b>Gap</b> is <code>token per share ÷ real share − 1</code>, after the dividend <b>multiplier</b>.
      </li>
      <li>
        <b>Tradable</b> only while the market is open. Otherwise it is <b>drift</b> vs the last close, outlined.
      </li>
      <li>Verified mints from Coingecko only. Lookalikes are never priced.</li>
      <li>Issuer mint and redeem is not open to retail.</li>
      <li>
        <b>Candles, trades and holders</b> are onchain, from Coingecko. Prices are per share when the multiplier can be confirmed against our snapshot, otherwise labelled token price. The line is the real share, dashed while the market is closed.
      </li>
    </ul>
  </>
);

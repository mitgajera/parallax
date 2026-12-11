export const TRADE_INFO = (
  <>
    <h4>Review here, sign in your own wallet</h4>
    <ul>
      <li>
        Quotes from <b>Jupiter</b>, refreshed when they expire, at most every 10 s.
      </li>
      <li>Execution price comes from the quoted in and out amounts, compared with the real share.</li>
      <li>
        A gap is <b>tradable</b> only while the market is open. Otherwise it is <b>drift</b>.
      </li>
      <li>
        <b>Paper trades</b> use no wallet and stay in this browser, marked before exit costs.
      </li>
    </ul>
  </>
);

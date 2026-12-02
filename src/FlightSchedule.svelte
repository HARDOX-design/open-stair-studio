<script>
  export let dimensions;

  const mm = value => value.toLocaleString('nl-NL', { maximumFractionDigits: 3 });
</script>

{#if dimensions.flightCount > 1}
  <section class="flight-schedule">
    <h2>Peilen en optredes</h2>
    <table class="parts-table" aria-label="Peilen en optredes per vlucht">
      <thead><tr><th>Vlucht</th><th>Van peil (mm)</th><th>Tot peil (mm)</th><th>Aantal optredes</th><th>Optrede (mm)</th></tr></thead>
      <tbody>
        {#each dimensions.flights as flight}
          <tr><td>{flight.label}</td><td>{mm(flight.baseElevation)}</td><td>{mm(flight.topElevation)}</td><td>{flight.risers}</td><td>{mm(flight.rise)}</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
{/if}

<style>
  .flight-schedule { margin: 0 0 1rem; break-inside: avoid; }
</style>

let easpDemoCount = 0;
document.getElementById('easp-demo-form').addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('easp-demo-received').textContent = document.getElementById('easp-demo-prompt').value;
  document.getElementById('easp-demo-count').textContent = 'Submissions: ' + (++easpDemoCount);
});

export function mountNavigation(page) {
  document.body.dataset.page = page

  if (window.initNavigation) {
    return window.initNavigation()
  }

  let script = document.getElementById('shared-navigation-script')
  if (!script) {
    script = document.createElement('script')
    script.id = 'shared-navigation-script'
    script.src = '/HTML/Navigation.js'
    document.head.appendChild(script)
  }

  return new Promise((resolve, reject) => {
    script.addEventListener('load', () => {
      if (window.initNavigation) {
        window.initNavigation().then(resolve, reject)
      } else {
        reject(new Error('Navigation initialization is unavailable.'))
      }
    }, { once: true })
    script.addEventListener('error', () => reject(new Error('Navigation.js could not be loaded.')), { once: true })
  })
}

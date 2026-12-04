import {ProjectBudget} from './model-budget-project.mjs'
try {
 const [action,...extra]=process.argv.slice(2)
 if(extra.length || !['initialize','complete','status'].includes(action))throw new Error('One explicit budget action required')
 const budget=new ProjectBudget(),state=budget[action]()
 console.log(JSON.stringify({scope:'project',currency:state.currency,limit_units:state.limit_units,charged:state.charged,held:state.held,available:state.available,breached:state.breached}))
}catch{
 console.error('Project model budget unavailable; existing state has been preserved. No model request was made.')
 process.exitCode=1
}

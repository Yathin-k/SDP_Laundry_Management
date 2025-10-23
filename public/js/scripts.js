// Utility function to handle API POST requests with form data
async function postFormData(url, formDataObject) { // formDataObject is a plain JS object
    try {
        const requestId = crypto.randomUUID(); // Generate unique request ID
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Request-ID': requestId
            },
            body: JSON.stringify(formDataObject)
        });

        // Try to parse JSON regardless of status for error messages, but prioritize specific handling
        const result = await response.json().catch(() => null); // Gracefully handle non-JSON responses

        if (response.status === 409) { // Duplicate request
            throw new Error(result?.error || 'Duplicate request detected.');
        }
        if (!response.ok) {
            const errorMsg = result?.error || result?.message || `Request failed with status ${response.status}`;
            throw new Error(errorMsg);
        }
        
        // Process successful response
        if (result.redirect) {
            window.location.href = result.redirect;
        } else if (result.error) { // Application-level error even with 2xx status
            alert(result.error);
        } else {
            alert(result.message || 'Operation successful');
        }
        return result;
    } catch (error) {
        console.error(`Error with ${url}:`, error);
        alert('Error: ' + error.message);
        throw error; // Re-throw for the caller to handle if needed (e.g., to re-enable submit button)
    }
}

// Utility function to handle API GET requests with table display
// columnConfig: array of objects e.g. [{label: 'User Name', key: 'name'}, {label: 'User ID', key: 'id'}]
// dataKey: string, key in the JSON response that holds the array of items. If null/undefined, intelligent detection is used.
async function getData(url, elementId, columnConfig = [], dataKey = null) {
    const element = document.getElementById(elementId);
    if (!element) {
        console.error(`Element with ID '${elementId}' not found for URL ${url}.`);
        return;
    }

    try {
        const response = await fetch(url);
        const jsonData = await response.json(); // Attempt to parse JSON first

        if (!response.ok) {
            const errorDetail = jsonData?.error || jsonData?.message || response.statusText || `HTTP error ${response.status}`;
            throw new Error(errorDetail);
        }

        let itemsToDisplay = [];
        if (dataKey && jsonData.hasOwnProperty(dataKey) && Array.isArray(jsonData[dataKey])) {
            itemsToDisplay = jsonData[dataKey];
        } else if (Array.isArray(jsonData)) { // If no specific dataKey, or key not found, check if jsonData itself is the array
            itemsToDisplay = jsonData;
        } else if (jsonData.hasOwnProperty('data') && Array.isArray(jsonData.data)) { // Common fallback if jsonData is an object with a 'data' array
            itemsToDisplay = jsonData.data;
        }
        // If itemsToDisplay is still not an array, the condition below will handle it.

        if (Array.isArray(itemsToDisplay) && itemsToDisplay.length > 0) {
            const table = document.createElement('table');
            const thead = document.createElement('thead');
            const headerRow = document.createElement('tr');
            columnConfig.forEach(col => {
                const th = document.createElement('th');
                th.textContent = col.label;
                headerRow.appendChild(th);
            });
            thead.appendChild(headerRow);
            table.appendChild(thead);

            const tbody = document.createElement('tbody');
            itemsToDisplay.forEach(item => {
                const row = document.createElement('tr');
                columnConfig.forEach(col => {
                    const td = document.createElement('td');
                    const value = item[col.key];
                    td.textContent = (value === undefined || value === null) ? '' : String(value);
                    row.appendChild(td);
                });
                tbody.appendChild(row);
            });
            table.appendChild(tbody);

            element.innerHTML = ''; // Clear previous content
            element.appendChild(table);

            // Special handling for /api/generate_bill total, which is part of jsonData, not itemsToDisplay
            if (url === '/api/generate_bill' && jsonData.hasOwnProperty('total')) {
                const totalPara = document.createElement('p');
                totalPara.textContent = `Total Amount: ₹${jsonData.total}`;
                totalPara.style.fontWeight = 'bold';
                element.appendChild(totalPara);
            }
        } else {
            element.innerHTML = `<p>No ${elementId.replace('List', '').replace('Summary','').toLowerCase()} available.</p>`;
        }
    } catch (error) {
        console.error(`Error fetching or processing ${url}:`, error);
        element.innerHTML = `<p>Error loading ${elementId.replace('List', '').replace('Summary','').toLowerCase()}. ${error.message}</p>`;
    }
}

// Back to top button functionality
window.onscroll = function() { scrollFunction() };
function scrollFunction() {
    const backToTopButton = document.getElementById("backToTop");
    if (backToTopButton) { // Ensure button exists
        if (document.body.scrollTop > 200 || document.documentElement.scrollTop > 200) {
            backToTopButton.classList.add("visible");
        } else {
            backToTopButton.classList.remove("visible");
        }
    }
}

// Smooth scrolling for anchor links
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
        e.preventDefault();
        const targetId = this.getAttribute('href');
        try {
            // Check if it's a valid selector (simple hash selectors are fine)
            if (targetId && targetId.length > 1 && targetId.startsWith('#')) {
                const target = document.querySelector(targetId);
                if (target) {
                    target.scrollIntoView({ behavior: 'smooth' });
                } else {
                    console.warn(`Smooth scroll target not found: ${targetId}`);
                }
            }
        } catch (error) { // Catches invalid selectors if querySelector throws
            console.warn(`Invalid selector for smooth scroll: ${targetId}`, error);
        }
    });
});

// FAQ toggle functionality
document.querySelectorAll('.faq-question').forEach(question => {
    question.addEventListener('click', () => {
        const faqItem = question.parentElement;
        if (faqItem) {
            faqItem.classList.toggle('active');
            const icon = question.querySelector('.faq-toggle i');
            if (icon) {
                if (faqItem.classList.contains('active')) {
                    icon.classList.replace('fa-plus', 'fa-minus');
                } else {
                    icon.classList.replace('fa-minus', 'fa-plus');
                }
            }
        }
    });
});

// Logout functionality
document.querySelectorAll('a[href="/api/logout"]').forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        fetch('/api/logout', { method: 'POST' })
            .then(response => response.json())
            .then(data => {
                if (data.redirect) window.location.href = data.redirect;
            })
            .catch(error => console.error('Logout error:', error));
    });
});

// Initialize page-specific scripts
document.addEventListener('DOMContentLoaded', () => {
    // Handle specified forms with AJAX POST
    const formsToHandleAjax = document.querySelectorAll('#registerForm, #loginForm, #placeOrderForm');
    
    formsToHandleAjax.forEach(form => {
        let isSubmitting = false;
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (isSubmitting) {
                console.log('Submission already in progress for form:', form.id);
                return;
            }
            isSubmitting = true;
            const submitBtn = form.querySelector('input[type="submit"], button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            const formData = new FormData(form);
            const dataObject = Object.fromEntries(formData.entries()); // Convert FormData to plain object
            
            let endpoint;
            const formIdLower = form.id ? form.id.toLowerCase() : '';

            // Endpoint mapping based on exact lowercase form ID
            if (formIdLower === 'registerform') endpoint = '/api/register';
            else if (formIdLower === 'loginform') endpoint = '/api/login';
            else if (formIdLower === 'placeorderform') endpoint = '/api/place_order';
            // Add other specific form ID to endpoint mappings if necessary

            if (endpoint) {
                try {
                    await postFormData(endpoint, dataObject);
                } catch (error) {
                    // Error already alerted by postFormData, logging for debug.
                    console.debug(`postFormData for ${form.id} completed with error (already handled).`, error);
                } finally {
                    isSubmitting = false;
                    if (submitBtn) submitBtn.disabled = false;
                }
            } else {
                console.warn('No AJAX endpoint defined for form:', form.id);
                isSubmitting = false; // Reset flag
                if (submitBtn) submitBtn.disabled = false; // Re-enable button
            }
        });
    });

    // Fetch past orders for user
    if (document.getElementById('pastOrdersList')) {
        getData('/api/past_orders', 'pastOrdersList', [
            {label: 'Cloth', key: 'cloth'},
            {label: 'Service', key: 'wash_type'},
            {label: 'Quantity', key: 'qty'}
        ]); // dataKey is null, intelligent detection handles direct array response
    }

    // Fetch bill summary for user
    if (document.getElementById('billSummary')) {
        getData('/api/generate_bill', 'billSummary', [
            {label: 'Cloth', key: 'cloth'},
            {label: 'Service', key: 'wash_type'},
            {label: 'Quantity', key: 'qty'},
            {label: 'Total (₹)', key: 'total'} // 'total' is a property of each item in the 'items' array
        ], 'items'); // 'items' is the key in JSON response holding the array of billable items
    }

    // Fetch admin view of all orders
    if (document.getElementById('ordersList')) {
        getData('/api/admin/orders', 'ordersList', [
            {label: 'User', key: 'user'},
            {label: 'Cloth', key: 'cloth'},
            {label: 'Service', key: 'wash_type'},
            {label: 'Quantity', key: 'qty'}
        ]); // dataKey is null, intelligent detection
    }

    // Fetch admin view of all users
    if (document.getElementById('usersList')) {
        getData('/api/admin/users', 'usersList', [
            {label: 'ID', key: 'id'},
            {label: 'Name', key: 'name'},
            {label: 'Phone', key: 'phone'},
            {label: 'Email', key: 'email'}
        ]); // dataKey is null, intelligent detection
    }
});